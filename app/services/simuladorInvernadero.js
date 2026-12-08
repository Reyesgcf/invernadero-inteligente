'use strict';
/**
 * SERVICIO: SimuladorInvernadero  (capa Modelo – lógica de negocio)
 * ===================================================================
 * Emula EN EL SERVIDOR el comportamiento físico de un invernadero:
 *
 *  - Ciclo día/noche comprimido (SIM_CICLO_DIA_MIN minutos = 24 h simuladas).
 *  - Cada magnitud evoluciona con un modelo de primer orden hacia un valor
 *    objetivo que depende del sol y de los actuadores, más ruido gaussiano.
 *  - Los actuadores influyen en los sensores:
 *      bomba      -> sube la humedad del suelo y la corriente
 *      ventilador -> baja la temperatura y la humedad del aire
 *      LED        -> sube la iluminancia y un poco la temperatura
 *      corriente  -> provoca caída de voltaje en el bus de 12 V
 *  - Fallas emuladas: sobrecarga, desconexión de sensor, falla de actuador
 *    y caída de tensión (aleatorias o inyectadas para la demostración).
 *  - Protección por sobrecarga y control automático con histéresis.
 *
 * Cada ciclo guarda las lecturas en la BD y registra eventos cuando un
 * sensor cambia de estado (OK / ALERTA / FUERA_DE_RANGO).
 */
const config = require('../config');
const { Sensor, ESTADOS_SENSOR } = require('../models/Sensor');
const { Actuador, ESTADOS_ACTUADOR, MODOS_ACTUADOR } = require('../models/Actuador');
const Lectura = require('../models/Lectura');
const { Evento } = require('../models/Evento');
const ErrorHttp = require('../utils/ErrorHttp');
const { limitar, ruido } = require('../utils/numeros');

/** Acciones que acepta un actuador. */
const ACCIONES = Object.freeze(['ENCENDER', 'APAGAR', 'ALTERNAR', 'NIVEL', 'MODO', 'RESET']);

/** Tipos de falla que se pueden emular. */
const TIPOS_FALLA = Object.freeze(['SOBRECARGA', 'DESCONEXION', 'FALLA', 'CAIDA_TENSION']);

/** Reglas del control automático (con histéresis para evitar oscilaciones). */
const REGLAS = Object.freeze({
  riego: { encenderBajo: 38, apagarSobre: 62 },           // % humedad del suelo
  ventilacion: { encenderSobre: 27, apagarBajo: 23.5 },   // °C
  iluminacion: { luxMinimo: 8000, horaInicio: 6, horaFin: 20 },
});

const HORA_INICIAL = 7;        // la simulación arranca a las 07:00
const CICLOS_CONFIRMACION = 2; // ciclos seguidos para confirmar un cambio de estado

class SimuladorInvernadero {
  constructor() {
    /** @type {Map<string, Sensor>} */
    this.sensores = new Map();
    /** @type {Map<string, Actuador>} */
    this.actuadores = new Map();
    this.valores = new Map();      // valor físico "real" de cada magnitud
    this.lecturas = new Map();     // última lectura medida { valor, estado, fecha }
    this.seguimiento = new Map();  // control de cambios de estado por sensor
    this.fallas = {
      sobrecargaCiclos: 0,
      sobrecargaActuador: null,
      caidaTensionCiclos: 0,
      desconexiones: new Map(),    // clave sensor -> ciclos restantes sin señal
    };
    this.nubosidad = 1;
    this.luzNatural = 0;
    this.inicio = Date.now();
    this.ciclos = 0;
    this.temporizador = null;
    this.ocupado = false;
    this.ultimaActualizacion = null;
    this.ultimaLimpieza = 0;
  }

  /** true si el simulador está corriendo. */
  get activo() {
    return this.temporizador !== null;
  }

  /* ------------------------------------------------------------------ */
  /*  Ciclo de vida                                                      */
  /* ------------------------------------------------------------------ */

  /** Carga sensores/actuadores desde la BD y arranca el ciclo periódico. */
  async iniciar() {
    const [sensores, actuadores, ultimos] = await Promise.all([
      Sensor.obtenerTodos(), Actuador.obtenerTodos(), Lectura.obtenerUltimosValores(30),
    ]);
    if (!sensores.length) {
      throw new Error('No hay sensores registrados en la base de datos. Ejecuta: npm run db:init');
    }
    // Continúa desde las últimas lecturas (si son recientes) para no provocar saltos al reiniciar
    for (const sensor of sensores) {
      this.sensores.set(sensor.clave, sensor);
      this.valores.set(sensor.clave, ultimos.get(sensor.id) ?? sensor.valorNominal);
    }
    for (const actuador of actuadores) this.actuadores.set(actuador.clave, actuador);

    await this.paso();
    this.temporizador = setInterval(() => {
      this.paso().catch((error) => console.error('[Simulador] Error en el ciclo:', error.message));
    }, config.simulacion.intervaloMs);

    console.log(`[Simulador] ${sensores.length} sensores y ${actuadores.length} actuadores emulados `
      + `(lectura cada ${config.simulacion.intervaloMs} ms, día simulado de ${config.simulacion.cicloDiaMin} min).`);
  }

  /** Detiene el ciclo periódico. */
  detener() {
    if (this.temporizador) clearInterval(this.temporizador);
    this.temporizador = null;
  }

  /** Un ciclo completo de simulación. */
  async paso() {
    if (this.ocupado) return; // evita ciclos encimados si la BD tarda
    this.ocupado = true;
    try {
      this.ciclos += 1;
      const k = config.simulacion.intervaloMs / 2000; // constantes calibradas para 2 s

      await this.procesarFallas();
      this.actualizarFisica(k);

      // 1) Medición de todos los sensores
      const fecha = new Date();
      const lote = [];
      for (const sensor of this.sensores.values()) {
        const valor = this.medir(sensor);
        const estado = sensor.evaluarEstado(valor);
        this.lecturas.set(sensor.clave, { valor, estado, fecha });
        lote.push({ sensorId: sensor.id, valor, estado, fecha });
      }
      await Lectura.registrarLote(lote);

      // 2) Eventos, protecciones y control automático
      await this.verificarCambiosDeEstado();
      await this.aplicarProtecciones();
      await this.controlAutomatico();

      this.ultimaActualizacion = fecha;
      await this.limpiezaPeriodica();
    } finally {
      this.ocupado = false;
    }
  }

  /* ------------------------------------------------------------------ */
  /*  Modelo físico                                                      */
  /* ------------------------------------------------------------------ */

  /** Hora del día simulada (0 a 24). */
  horaSimulada() {
    const cicloMs = config.simulacion.cicloDiaMin * 60_000;
    const fase = ((Date.now() - this.inicio) % cicloMs) / cicloMs;
    return ((fase + HORA_INICIAL / 24) % 1) * 24;
  }

  /** Fracción de salida (0–1) de un actuador. */
  salida(clave) {
    return this.actuadores.get(clave)?.factorSalida ?? 0;
  }

  /** Actualiza el valor físico "real" de cada magnitud. */
  actualizarFisica(k) {
    const v = this.valores;
    const actual = (clave) => v.get(clave) ?? 0;
    const hora = this.horaSimulada();
    const sol = hora >= 6 && hora <= 18 ? Math.sin((Math.PI * (hora - 6)) / 12) : 0;

    this.nubosidad = limitar(this.nubosidad + ruido(0.02), 0.6, 1);
    const bomba = this.salida('BOMBA');
    const vent = this.salida('VENT');
    const led = this.salida('LED');

    // Iluminancia: luz solar filtrada por nubes + lámpara LED
    this.luzNatural = 42_000 * sol * this.nubosidad;
    v.set('LUZ', this.luzNatural + 12_000 * led);

    // Temperatura: tiende a un objetivo (sol y LED calientan, ventilador enfría)
    const tempObjetivo = 18.5 + 15 * sol * this.nubosidad + 2 * led - 7 * vent;
    v.set('TEMP', actual('TEMP') + (tempObjetivo - actual('TEMP')) * 0.04 * k);

    // Humedad relativa: baja con el sol y la ventilación, sube al regar
    const humObjetivo = 78 - 22 * sol + 6 * bomba - 12 * vent;
    v.set('HUM', actual('HUM') + (humObjetivo - actual('HUM')) * 0.05 * k);

    // Humedad del suelo: evaporación constante, la bomba la recupera
    const evaporacion = (0.05 + 0.10 * sol + 0.03 * vent) * k;
    v.set('SUELO', limitar(actual('SUELO') - evaporacion + 0.9 * bomba * k, 0, 100));

    // Corriente total: electrónica de control + suma de actuadores (+ sobrecarga emulada)
    let corriente = 0.18;
    for (const actuador of this.actuadores.values()) corriente += actuador.corrienteA;
    if (this.fallas.sobrecargaCiclos > 0) {
      corriente += 3.0;
      this.fallas.sobrecargaCiclos -= 1;
    }
    v.set('CORR', corriente);

    // Voltaje del bus: caída por resistencia interna de la fuente (+ caída emulada)
    let voltaje = 12.6 - 0.22 * corriente;
    if (this.fallas.caidaTensionCiclos > 0) {
      voltaje -= 2.3;
      this.fallas.caidaTensionCiclos -= 1;
    }
    v.set('VOLT', voltaje);
  }

  /**
   * Emula la lectura de un sensor: valor real + ruido, saturado al rango
   * del sensor y cuantizado a su resolución. null si está desconectado.
   */
  medir(sensor) {
    if (this.fallas.desconexiones.has(sensor.clave)) return null;
    const sigma = (sensor.normalMax - sensor.normalMin) * 0.01;
    const bruto = (this.valores.get(sensor.clave) ?? sensor.valorNominal) + ruido(sigma);
    return sensor.cuantizar(sensor.limitarAlRango(bruto));
  }

  /* ------------------------------------------------------------------ */
  /*  Eventos por cambio de estado                                       */
  /* ------------------------------------------------------------------ */

  /**
   * Registra un evento cuando un sensor cambia de estado de forma sostenida
   * (CICLOS_CONFIRMACION ciclos seguidos) para no llenar la bitácora con ruido.
   */
  async verificarCambiosDeEstado() {
    for (const sensor of this.sensores.values()) {
      const lectura = this.lecturas.get(sensor.clave);
      if (!lectura || lectura.estado === ESTADOS_SENSOR.DESCONECTADO) continue;

      const seg = this.seguimiento.get(sensor.clave);
      if (!seg) {
        this.seguimiento.set(sensor.clave, { confirmado: lectura.estado, candidato: lectura.estado, cuenta: 0 });
        continue;
      }
      if (lectura.estado === seg.confirmado) {
        seg.candidato = lectura.estado;
        seg.cuenta = 0;
        continue;
      }
      if (lectura.estado === seg.candidato) seg.cuenta += 1;
      else {
        seg.candidato = lectura.estado;
        seg.cuenta = 1;
      }
      if (seg.cuenta >= CICLOS_CONFIRMACION) {
        seg.confirmado = lectura.estado;
        seg.cuenta = 0;
        await this.registrarCambioDeEstado(sensor, lectura.estado, lectura.valor);
      }
    }
  }

  async registrarCambioDeEstado(sensor, estado, valor) {
    const u = sensor.unidad;
    const texto = `${valor} ${u}`;
    if (estado === ESTADOS_SENSOR.OK) {
      await Evento.registrar({
        tipo: 'NORMALIZADO', severidad: 'INFO', sensorId: sensor.id, valor,
        mensaje: `${sensor.nombre} volvió al rango normal (${texto}).`,
      });
    } else if (estado === ESTADOS_SENSOR.ALERTA) {
      await Evento.registrar({
        tipo: 'ALERTA', severidad: 'ADVERTENCIA', sensorId: sensor.id, valor,
        mensaje: `${sensor.nombre} en alerta: ${texto} (normal ${sensor.normalMin}–${sensor.normalMax} ${u}).`,
      });
    } else if (estado === ESTADOS_SENSOR.FUERA_DE_RANGO) {
      await Evento.registrar({
        tipo: 'FUERA_DE_RANGO', severidad: 'CRITICO', sensorId: sensor.id, valor,
        mensaje: `${sensor.nombre} fuera de rango: ${texto} (límites ${sensor.alertaMin}–${sensor.alertaMax} ${u}).`,
      });
    }
  }

  /* ------------------------------------------------------------------ */
  /*  Fallas emuladas y protecciones                                     */
  /* ------------------------------------------------------------------ */

  /** Avanza las fallas activas y, con baja probabilidad, genera una nueva. */
  async procesarFallas() {
    for (const [clave, restantes] of this.fallas.desconexiones) {
      if (restantes <= 1) {
        this.fallas.desconexiones.delete(clave);
        const sensor = this.sensores.get(clave);
        await Evento.registrar({
          tipo: 'NORMALIZADO', severidad: 'INFO', sensorId: sensor.id,
          mensaje: `${sensor.nombre}: señal restablecida.`,
        });
      } else {
        this.fallas.desconexiones.set(clave, restantes - 1);
      }
    }

    if (Math.random() < config.simulacion.probFalla) {
      const tipo = TIPOS_FALLA[Math.floor(Math.random() * TIPOS_FALLA.length)];
      await this.inyectarFalla(tipo, null);
    }
  }

  /**
   * Inyecta una falla en la simulación (aleatoria o solicitada por el usuario).
   * @param {string} tipo  SOBRECARGA | DESCONEXION | FALLA | CAIDA_TENSION
   * @param {string|null} clave Sensor o actuador afectado (opcional)
   */
  async inyectarFalla(tipo, clave = null) {
    const elegir = (lista) => lista[Math.floor(Math.random() * lista.length)];

    switch (tipo) {
      case 'SOBRECARGA': {
        const actuador = clave ? this.buscarActuador(clave) : this.actuadores.get('BOMBA') ?? elegir([...this.actuadores.values()]);
        this.fallas.sobrecargaCiclos = 4;
        this.fallas.sobrecargaActuador = actuador.clave;
        return { tipo, mensaje: `Cortocircuito emulado en la línea de "${actuador.nombre}". La protección actuará en el siguiente ciclo.` };
      }
      case 'DESCONEXION': {
        const sensor = clave ? this.buscarSensor(clave) : elegir([...this.sensores.values()]);
        this.fallas.desconexiones.set(sensor.clave, 6);
        await Evento.registrar({
          tipo: 'DESCONEXION', severidad: 'ADVERTENCIA', sensorId: sensor.id,
          mensaje: `${sensor.nombre} sin señal: posible cable desconectado.`,
        });
        return { tipo, mensaje: `Sensor "${sensor.nombre}" desconectado temporalmente.` };
      }
      case 'FALLA': {
        const candidatos = [...this.actuadores.values()].filter((a) => a.tipo !== 'ALARMA' && a.estado !== ESTADOS_ACTUADOR.FALLA);
        const actuador = clave ? this.buscarActuador(clave) : elegir(candidatos.length ? candidatos : [...this.actuadores.values()]);
        actuador.estado = ESTADOS_ACTUADOR.FALLA;
        actuador.conectado = false;
        await this.persistir(actuador, 'FALLA', null, 'SISTEMA');
        await Evento.registrar({
          tipo: 'FALLA', severidad: 'CRITICO', actuadorId: actuador.id,
          mensaje: `${actuador.nombre} reporta falla (driver sin respuesta). Requiere restablecer.`,
        });
        return { tipo, mensaje: `Falla emulada en "${actuador.nombre}".` };
      }
      case 'CAIDA_TENSION': {
        this.fallas.caidaTensionCiclos = 5;
        const voltaje = this.sensores.get('VOLT');
        await Evento.registrar({
          tipo: 'FALLA', severidad: 'ADVERTENCIA', sensorId: voltaje?.id ?? null,
          mensaje: 'Caída de tensión en la fuente de 12 V.',
        });
        return { tipo, mensaje: 'Caída de tensión emulada durante 5 ciclos.' };
      }
      default:
        throw new ErrorHttp(400, `Tipo de falla no válido. Use: ${TIPOS_FALLA.join(', ')}`);
    }
  }

  /**
   * Protección por sobrecarga: si la corriente supera el límite de alerta,
   * se desconecta el actuador responsable y queda en estado FALLA.
   */
  async aplicarProtecciones() {
    const sensor = this.sensores.get('CORR');
    const lectura = this.lecturas.get('CORR');
    if (!sensor || lectura?.valor == null || lectura.valor <= sensor.alertaMax) return;

    const responsable = this.actuadores.get(this.fallas.sobrecargaActuador)
      ?? [...this.actuadores.values()].sort((a, b) => b.corrienteA - a.corrienteA)[0];
    this.fallas.sobrecargaCiclos = 0;
    this.fallas.sobrecargaActuador = null;

    if (responsable && responsable.estado !== ESTADOS_ACTUADOR.FALLA) {
      responsable.estado = ESTADOS_ACTUADOR.FALLA;
      await this.persistir(responsable, 'PROTECCION', null, 'SISTEMA');
    }
    await Evento.registrar({
      tipo: 'SOBRECARGA', severidad: 'CRITICO', sensorId: sensor.id, actuadorId: responsable?.id ?? null,
      valor: lectura.valor,
      mensaje: `Sobrecarga: ${lectura.valor} A (límite ${sensor.alertaMax} A). La protección desconectó "${responsable?.nombre ?? 'actuador'}".`,
    });
  }

  /* ------------------------------------------------------------------ */
  /*  Control automático                                                 */
  /* ------------------------------------------------------------------ */

  async controlAutomatico() {
    const enAuto = (clave) => {
      const a = this.actuadores.get(clave);
      return a && a.modo === MODOS_ACTUADOR.AUTOMATICO && a.estado !== ESTADOS_ACTUADOR.FALLA ? a : null;
    };
    const valor = (clave) => this.lecturas.get(clave)?.valor ?? null;

    // Riego por humedad del suelo
    const bomba = enAuto('BOMBA');
    const suelo = valor('SUELO');
    if (bomba && suelo !== null) {
      if (suelo < REGLAS.riego.encenderBajo && !bomba.encendido) await this.cambiarAutomatico(bomba, true);
      else if (suelo > REGLAS.riego.apagarSobre && bomba.encendido) await this.cambiarAutomatico(bomba, false);
    }

    // Ventilación proporcional a la temperatura
    const vent = enAuto('VENT');
    const temp = valor('TEMP');
    if (vent && temp !== null) {
      if (temp > REGLAS.ventilacion.encenderSobre) {
        const nivel = limitar(Math.round(((temp - 24) * 20) / 10) * 10, 40, 100);
        if (!vent.encendido || vent.nivel !== nivel) await this.cambiarAutomatico(vent, true, nivel);
      } else if (temp < REGLAS.ventilacion.apagarBajo && vent.encendido) {
        await this.cambiarAutomatico(vent, false);
      }
    }

    // Iluminación suplementaria en horario diurno con poca luz natural
    const led = enAuto('LED');
    if (led) {
      const hora = this.horaSimulada();
      const r = REGLAS.iluminacion;
      const debeEncender = hora >= r.horaInicio && hora < r.horaFin && this.luzNatural < r.luxMinimo;
      if (debeEncender && !led.encendido) await this.cambiarAutomatico(led, true, 100);
      else if (!debeEncender && led.encendido) await this.cambiarAutomatico(led, false);
    }

    // Alarma ante cualquier condición crítica
    const alarma = enAuto('ALARMA');
    if (alarma) {
      const critico = [...this.lecturas.values()].some((l) => l.estado === ESTADOS_SENSOR.FUERA_DE_RANGO
        || l.estado === ESTADOS_SENSOR.DESCONECTADO)
        || [...this.actuadores.values()].some((a) => a.estado === ESTADOS_ACTUADOR.FALLA);
      if (critico !== alarma.encendido) await this.cambiarAutomatico(alarma, critico);
    }
  }

  async cambiarAutomatico(actuador, encender, nivel = null) {
    actuador.estado = encender ? ESTADOS_ACTUADOR.ENCENDIDO : ESTADOS_ACTUADOR.APAGADO;
    if (nivel !== null) actuador.nivel = nivel;
    if (encender && actuador.regulable && actuador.nivel === 0) actuador.nivel = 100;
    await this.persistir(actuador, nivel !== null ? 'NIVEL' : encender ? 'ENCENDER' : 'APAGAR', nivel, 'AUTOMATICO');
  }

  /* ------------------------------------------------------------------ */
  /*  Comandos del usuario                                               */
  /* ------------------------------------------------------------------ */

  /**
   * Ejecuta un comando sobre un actuador y lo persiste en la BD.
   * @param {string} clave  Clave del actuador (BOMBA, VENT, LED, ALARMA)
   * @param {string} accion ENCENDER | APAGAR | ALTERNAR | NIVEL | MODO | RESET
   * @param {*} valor       Nivel 0–100 (NIVEL) o MANUAL/AUTOMATICO (MODO)
   * @returns {Promise<Actuador>}
   */
  async ejecutarComando(clave, accion, valor, origen = 'USUARIO') {
    const actuador = this.buscarActuador(clave);
    const orden = String(accion ?? '').toUpperCase();
    if (!ACCIONES.includes(orden)) {
      throw new ErrorHttp(400, `Acción no válida. Use: ${ACCIONES.join(', ')}`);
    }

    if (orden === 'MODO') {
      const modo = String(valor ?? '').toUpperCase();
      if (!Object.values(MODOS_ACTUADOR).includes(modo)) {
        throw new ErrorHttp(400, 'El modo debe ser MANUAL o AUTOMATICO.');
      }
      actuador.modo = modo;
    } else if (orden === 'RESET') {
      if (actuador.estado !== ESTADOS_ACTUADOR.FALLA) {
        throw new ErrorHttp(409, `${actuador.nombre} no está en falla.`);
      }
      actuador.estado = ESTADOS_ACTUADOR.APAGADO;
      actuador.conectado = true;
      await Evento.registrar({
        tipo: 'NORMALIZADO', severidad: 'INFO', actuadorId: actuador.id,
        mensaje: `${actuador.nombre} restablecido por el operador.`,
      });
    } else {
      // Primero se valida la petición (400) y después el estado del actuador (409)
      if (orden === 'NIVEL' && !actuador.regulable) {
        throw new ErrorHttp(400, `${actuador.nombre} no admite nivel (solo encendido/apagado).`);
      }
      if (orden === 'NIVEL' && !(Number.isFinite(Number(valor)) && valor !== null && valor !== '' && Number(valor) >= 0 && Number(valor) <= 100)) {
        throw new ErrorHttp(400, 'El nivel debe ser un número entre 0 y 100.');
      }
      if (actuador.estado === ESTADOS_ACTUADOR.FALLA) {
        throw new ErrorHttp(409, `${actuador.nombre} está en FALLA. Restablécelo antes de operarlo.`);
      }
      if (actuador.modo === MODOS_ACTUADOR.AUTOMATICO) {
        throw new ErrorHttp(409, `${actuador.nombre} está en modo automático. Cámbialo a manual para operarlo.`);
      }
      switch (orden) {
        case 'ENCENDER':
          actuador.estado = ESTADOS_ACTUADOR.ENCENDIDO;
          if (actuador.regulable && actuador.nivel === 0) actuador.nivel = 100;
          break;
        case 'APAGAR':
          actuador.estado = ESTADOS_ACTUADOR.APAGADO;
          break;
        case 'ALTERNAR':
          return this.ejecutarComando(clave, actuador.encendido ? 'APAGAR' : 'ENCENDER', null, origen);
        case 'NIVEL': {
          if (!actuador.regulable) throw new ErrorHttp(400, `${actuador.nombre} no admite nivel (solo encendido/apagado).`);
          const nivel = Number(valor);
          if (!Number.isFinite(nivel) || nivel < 0 || nivel > 100) {
            throw new ErrorHttp(400, 'El nivel debe ser un número entre 0 y 100.');
          }
          actuador.nivel = Math.round(nivel);
          actuador.estado = actuador.nivel > 0 ? ESTADOS_ACTUADOR.ENCENDIDO : ESTADOS_ACTUADOR.APAGADO;
          break;
        }
        default:
          break;
      }
    }

    await this.persistir(actuador, orden, valor ?? null, origen);
    return actuador;
  }

  /** Guarda el estado del actuador y registra el comando en la bitácora. */
  async persistir(actuador, accion, valor, origen) {
    await Actuador.guardarEstado(actuador);
    await Actuador.registrarComando({ actuador, accion, valor, origen });
  }

  /* ------------------------------------------------------------------ */
  /*  Consultas                                                          */
  /* ------------------------------------------------------------------ */

  buscarSensor(clave) {
    const sensor = this.sensores.get(String(clave ?? '').toUpperCase());
    if (!sensor) throw new ErrorHttp(404, `No existe el sensor "${clave}".`);
    return sensor;
  }

  buscarActuador(clave) {
    const actuador = this.actuadores.get(String(clave ?? '').toUpperCase());
    if (!actuador) throw new ErrorHttp(404, `No existe el actuador "${clave}".`);
    return actuador;
  }

  /** Sensor con su hoja de datos y su última lectura. */
  sensorConLectura(sensor) {
    const lectura = this.lecturas.get(sensor.clave);
    return {
      ...sensor.toJSON(),
      valor: lectura?.valor ?? null,
      estado: lectura?.estado ?? ESTADOS_SENSOR.DESCONECTADO,
      fecha: lectura?.fecha ?? null,
    };
  }

  /** Instantánea completa del sistema (para el panel). */
  obtenerEstado() {
    const sensores = [...this.sensores.values()].map((s) => this.sensorConLectura(s));
    const actuadores = [...this.actuadores.values()].map((a) => a.toJSON());
    const contar = (estado) => sensores.filter((s) => s.estado === estado).length;
    const hora = this.horaSimulada();
    const hh = String(Math.floor(hora)).padStart(2, '0');
    const mm = String(Math.floor((hora % 1) * 60)).padStart(2, '0');

    return {
      fecha: this.ultimaActualizacion,
      simulacion: {
        horaSimulada: `${hh}:${mm}`,
        esDeDia: hora >= 6 && hora < 18,
        intervaloMs: config.simulacion.intervaloMs,
        cicloDiaMin: config.simulacion.cicloDiaMin,
        ciclos: this.ciclos,
      },
      resumen: {
        ok: contar(ESTADOS_SENSOR.OK),
        alerta: contar(ESTADOS_SENSOR.ALERTA),
        fueraDeRango: contar(ESTADOS_SENSOR.FUERA_DE_RANGO),
        desconectados: contar(ESTADOS_SENSOR.DESCONECTADO),
        actuadoresEncendidos: actuadores.filter((a) => a.estado === ESTADOS_ACTUADOR.ENCENDIDO).length,
        actuadoresEnFalla: actuadores.filter((a) => a.estado === ESTADOS_ACTUADOR.FALLA).length,
      },
      sensores,
      actuadores,
    };
  }

  /** Borra lecturas antiguas una vez por hora. */
  async limpiezaPeriodica() {
    if (Date.now() - this.ultimaLimpieza < 3_600_000) return;
    this.ultimaLimpieza = Date.now();
    const borradas = await Lectura.eliminarAntiguas(config.simulacion.retencionDias);
    if (borradas) console.log(`[Simulador] ${borradas} lecturas antiguas eliminadas.`);
  }
}

// Se exporta una única instancia (patrón Singleton): un solo invernadero.
module.exports = new SimuladorInvernadero();
module.exports.ACCIONES = ACCIONES;
module.exports.TIPOS_FALLA = TIPOS_FALLA;
