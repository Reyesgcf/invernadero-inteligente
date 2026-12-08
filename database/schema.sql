-- =====================================================================
--  Invernadero Inteligente · Esquema de base de datos relacional
--  Compatible con MySQL 8+ y MariaDB 10.4+ (XAMPP)
--
--  Se puede ejecutar de dos formas:
--    1) npm run db:init            (recomendado)
--    2) phpMyAdmin > Importar > seleccionar este archivo
--
--  ATENCIÓN: borra y vuelve a crear las tablas (se pierden lecturas previas).
-- =====================================================================

CREATE DATABASE IF NOT EXISTS invernadero CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
USE invernadero;

SET FOREIGN_KEY_CHECKS = 0;
DROP VIEW  IF EXISTS vista_lecturas;
DROP TABLE IF EXISTS eventos;
DROP TABLE IF EXISTS comandos_actuador;
DROP TABLE IF EXISTS lecturas;
DROP TABLE IF EXISTS actuadores;
DROP TABLE IF EXISTS sensores;
SET FOREIGN_KEY_CHECKS = 1;

-- ---------------------------------------------------------------------
-- SENSORES: "hoja de datos" de cada sensor emulado
--   rango_*   : capacidad física del sensor (lo que puede medir)
--   normal_*  : intervalo de operación correcta      -> estado OK
--   alerta_*  : intervalo tolerable fuera de lo normal -> estado ALERTA
--   fuera de alerta_*                                   -> FUERA_DE_RANGO
-- ---------------------------------------------------------------------
CREATE TABLE sensores (
  id                INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  clave             VARCHAR(20)   NOT NULL UNIQUE,
  nombre            VARCHAR(60)   NOT NULL,
  magnitud          VARCHAR(40)   NOT NULL,
  unidad            VARCHAR(10)   NOT NULL,
  modelo_referencia VARCHAR(40)   NOT NULL,
  interfaz          VARCHAR(40)   NOT NULL,
  descripcion       VARCHAR(255)  NOT NULL,
  rango_min         DECIMAL(10,2) NOT NULL,
  rango_max         DECIMAL(10,2) NOT NULL,
  resolucion        DECIMAL(10,3) NOT NULL,
  precision_txt     VARCHAR(40)   NOT NULL,
  valor_nominal     DECIMAL(10,2) NOT NULL,
  normal_min        DECIMAL(10,2) NOT NULL,
  normal_max        DECIMAL(10,2) NOT NULL,
  alerta_min        DECIMAL(10,2) NOT NULL,
  alerta_max        DECIMAL(10,2) NOT NULL,
  decimales         TINYINT UNSIGNED NOT NULL DEFAULT 1,
  activo            TINYINT(1)    NOT NULL DEFAULT 1,
  creado_en         TIMESTAMP     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT chk_sensor_rangos CHECK (
    rango_min <= alerta_min AND alerta_min <= normal_min AND
    normal_min <= normal_max AND normal_max <= alerta_max AND alerta_max <= rango_max
  )
) ENGINE=InnoDB;

-- ---------------------------------------------------------------------
-- LECTURAS: histórico de valores medidos (timestamp, valor, tipo de sensor)
-- ---------------------------------------------------------------------
CREATE TABLE lecturas (
  id            BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  sensor_id     INT UNSIGNED  NOT NULL,
  valor         DECIMAL(10,2) NULL,  -- NULL = sensor desconectado (sin señal)
  estado        ENUM('OK','ALERTA','FUERA_DE_RANGO','DESCONECTADO') NOT NULL,
  registrado_en DATETIME(3)   NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  INDEX idx_lecturas_sensor_fecha (sensor_id, registrado_en),
  CONSTRAINT fk_lecturas_sensor FOREIGN KEY (sensor_id) REFERENCES sensores(id) ON DELETE CASCADE
) ENGINE=InnoDB;

-- ---------------------------------------------------------------------
-- ACTUADORES: dispositivos de salida y su estado actual
-- ---------------------------------------------------------------------
CREATE TABLE actuadores (
  id                INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  clave             VARCHAR(20)  NOT NULL UNIQUE,
  nombre            VARCHAR(60)  NOT NULL,
  tipo              ENUM('RELEVADOR','LED','MOTOR','ALARMA') NOT NULL,
  modelo_referencia VARCHAR(60)  NOT NULL,
  interfaz          VARCHAR(60)  NOT NULL,
  descripcion       VARCHAR(255) NOT NULL,
  voltaje_nominal   DECIMAL(6,2) NOT NULL,
  corriente_nominal DECIMAL(6,2) NOT NULL,  -- corriente a plena salida (A)
  regulable         TINYINT(1)   NOT NULL DEFAULT 0,  -- 1 = admite nivel PWM 0–100 %
  estado            ENUM('ENCENDIDO','APAGADO','FALLA') NOT NULL DEFAULT 'APAGADO',
  nivel             TINYINT UNSIGNED NOT NULL DEFAULT 0,
  modo              ENUM('MANUAL','AUTOMATICO') NOT NULL DEFAULT 'MANUAL',
  conectado         TINYINT(1)   NOT NULL DEFAULT 1,
  actualizado_en    DATETIME(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  CONSTRAINT chk_actuador_nivel CHECK (nivel BETWEEN 0 AND 100)
) ENGINE=InnoDB;

-- ---------------------------------------------------------------------
-- COMANDOS_ACTUADOR: bitácora de cada orden enviada a un actuador
-- ---------------------------------------------------------------------
CREATE TABLE comandos_actuador (
  id                BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  actuador_id       INT UNSIGNED NOT NULL,
  accion            VARCHAR(20)  NOT NULL,
  valor             VARCHAR(20)  NULL,
  estado_resultante ENUM('ENCENDIDO','APAGADO','FALLA') NOT NULL,
  nivel_resultante  TINYINT UNSIGNED NOT NULL,
  modo_resultante   ENUM('MANUAL','AUTOMATICO') NOT NULL,
  origen            ENUM('USUARIO','AUTOMATICO','SISTEMA') NOT NULL,
  registrado_en     DATETIME(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  INDEX idx_comandos_actuador_fecha (actuador_id, registrado_en),
  CONSTRAINT fk_comandos_actuador FOREIGN KEY (actuador_id) REFERENCES actuadores(id) ON DELETE CASCADE
) ENGINE=InnoDB;

-- ---------------------------------------------------------------------
-- EVENTOS: sobrecarga, desconexión, falla, alertas y normalizaciones
-- ---------------------------------------------------------------------
CREATE TABLE eventos (
  id            BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  tipo          ENUM('SOBRECARGA','DESCONEXION','FALLA','ALERTA','FUERA_DE_RANGO','NORMALIZADO','INFO') NOT NULL,
  severidad     ENUM('INFO','ADVERTENCIA','CRITICO') NOT NULL,
  sensor_id     INT UNSIGNED  NULL,
  actuador_id   INT UNSIGNED  NULL,
  valor         DECIMAL(10,2) NULL,
  mensaje       VARCHAR(255)  NOT NULL,
  atendido      TINYINT(1)    NOT NULL DEFAULT 0,
  atendido_en   DATETIME      NULL,
  registrado_en DATETIME(3)   NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  INDEX idx_eventos_fecha (registrado_en),
  INDEX idx_eventos_atendido (atendido),
  CONSTRAINT fk_eventos_sensor   FOREIGN KEY (sensor_id)   REFERENCES sensores(id)   ON DELETE SET NULL,
  CONSTRAINT fk_eventos_actuador FOREIGN KEY (actuador_id) REFERENCES actuadores(id) ON DELETE SET NULL
) ENGINE=InnoDB;

-- ---------------------------------------------------------------------
-- Vista de apoyo: lecturas con el tipo de sensor (para consultas/reportes)
-- ---------------------------------------------------------------------
CREATE VIEW vista_lecturas AS
SELECT l.id, l.registrado_en, s.clave AS sensor, s.magnitud AS tipo_sensor,
       l.valor, s.unidad, l.estado
FROM lecturas l
JOIN sensores s ON s.id = l.sensor_id;

-- =====================================================================
--  DATOS INICIALES (hojas de datos de los dispositivos emulados)
-- =====================================================================
INSERT INTO sensores
 (clave, nombre, magnitud, unidad, modelo_referencia, interfaz, descripcion,
  rango_min, rango_max, resolucion, precision_txt, valor_nominal,
  normal_min, normal_max, alerta_min, alerta_max, decimales)
VALUES
 ('TEMP',  'Temperatura ambiente', 'Temperatura', '°C', 'DHT22 (AM2302)', 'Digital 1-Wire',
  'Mide la temperatura del aire dentro del invernadero.',
  -40, 80, 0.1, '±0.5 °C', 24, 18, 28, 12, 35, 1),
 ('HUM',   'Humedad relativa', 'Humedad relativa', '%', 'DHT22 (AM2302)', 'Digital 1-Wire',
  'Mide la humedad relativa del aire.',
  0, 100, 0.1, '±2 % HR', 65, 50, 80, 35, 90, 1),
 ('LUZ',   'Iluminancia', 'Iluminancia', 'lx', 'BH1750', 'I2C',
  'Mide la intensidad de luz que reciben las plantas (natural + lámpara LED).',
  0, 65535, 1, '±20 %', 20000, 10000, 40000, 0, 55000, 0),
 ('SUELO', 'Humedad del suelo', 'Humedad volumétrica', '%', 'Capacitivo v1.2', 'Analógica (ADC 10 bits)',
  'Mide el contenido de agua del sustrato; determina la necesidad de riego.',
  0, 100, 0.1, '±3 %', 55, 40, 70, 25, 85, 1),
 ('VOLT',  'Voltaje de alimentación', 'Voltaje DC', 'V', 'INA219', 'I2C',
  'Mide el voltaje del bus de 12 V que alimenta a los actuadores.',
  0, 26, 0.01, '±0.5 %', 12, 11.5, 12.8, 10.5, 13.5, 2),
 ('CORR',  'Corriente total', 'Corriente DC', 'A', 'ACS712-5A', 'Analógica (ADC 10 bits)',
  'Mide la corriente total consumida por los actuadores; detecta sobrecargas.',
  0, 5, 0.01, '±1.5 %', 1, 0, 2.5, 0, 3, 2);

INSERT INTO actuadores
 (clave, nombre, tipo, modelo_referencia, interfaz, descripcion,
  voltaje_nominal, corriente_nominal, regulable, estado, nivel, modo)
VALUES
 ('BOMBA',  'Bomba de riego', 'RELEVADOR', 'Bomba 12 V + relevador SRD-05VDC-SL-C', 'Salida digital (GPIO)',
  'Bomba sumergible que riega el sustrato. Se acciona con un relevador.',
  12, 1.25, 0, 'APAGADO', 100, 'AUTOMATICO'),
 ('VENT',   'Ventilador', 'MOTOR', 'Ventilador DC 12 V + MOSFET IRLZ44N', 'PWM 25 kHz',
  'Extrae aire caliente y húmedo. Velocidad regulable por PWM.',
  12, 0.55, 1, 'APAGADO', 0, 'AUTOMATICO'),
 ('LED',    'Lámpara LED de crecimiento', 'LED', 'Tira LED full spectrum 12 V', 'PWM 1 kHz',
  'Iluminación suplementaria cuando la luz natural es insuficiente.',
  12, 0.70, 1, 'APAGADO', 0, 'MANUAL'),
 ('ALARMA', 'Alarma (buzzer + LED)', 'ALARMA', 'Buzzer activo 12 V + LED rojo', 'Salida digital (GPIO)',
  'Aviso sonoro y luminoso ante condiciones críticas o fallas.',
  12, 0.08, 0, 'APAGADO', 100, 'AUTOMATICO');

INSERT INTO eventos (tipo, severidad, mensaje, atendido)
VALUES ('INFO', 'INFO', 'Base de datos inicializada con la configuración de fábrica.', 1);
