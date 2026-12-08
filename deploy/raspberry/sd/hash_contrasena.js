// =====================================================================
//  Invernadero Inteligente - hash de contraseña para cloud-init
// ---------------------------------------------------------------------
//  Lee una contraseña por la entrada estándar (nunca por la línea de
//  comandos, para que no quede en la lista de procesos) y escribe su
//  hash SHA-512 crypt ("$6$sal$hash"), el formato que acepta el campo
//  "passwd:" de cloud-init y /etc/shadow en Raspberry Pi OS.
//
//  Implementa el algoritmo de Ulrich Drepper "Unix crypt using SHA-256
//  and SHA-512" (https://www.akkadia.org/drepper/SHA-crypt.txt), con
//  5000 rondas (valor por omisión, sin prefijo "rounds=").
//
//  Uso:  "mi-contraseña" | node hash_contrasena.js
//        node hash_contrasena.js --probar      (vectores de prueba)
// =====================================================================
'use strict';
const crypto = require('node:crypto');

const ALFABETO = './0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';

function sha512(...partes) {
  const h = crypto.createHash('sha512');
  for (const p of partes) h.update(p);
  return h.digest();
}

/** Repite los bytes de `fuente` hasta completar `longitud` bytes. */
function repetir(fuente, longitud) {
  const salida = Buffer.alloc(longitud);
  for (let i = 0; i < longitud; i++) salida[i] = fuente[i % fuente.length];
  return salida;
}

function sha512Crypt(contrasena, sal, rondas = 5000, rondasExplicitas = false) {
  const P = Buffer.from(contrasena, 'utf8');
  const S = Buffer.from(sal.slice(0, 16), 'utf8');

  // Digest B
  const B = sha512(P, S, P);

  // Digest A
  const ctxA = crypto.createHash('sha512');
  ctxA.update(P);
  ctxA.update(S);
  ctxA.update(repetir(B, P.length));
  for (let n = P.length; n > 0; n >>= 1) ctxA.update(n & 1 ? B : P);
  let A = ctxA.digest();

  // Secuencias P y S
  const DP = sha512(...Array(P.length).fill(P));
  const Pseq = repetir(DP, P.length);
  const DS = sha512(...Array(16 + A[0]).fill(S));
  const Sseq = repetir(DS, S.length);

  // Rondas
  let C = A;
  for (let i = 0; i < rondas; i++) {
    const ctx = crypto.createHash('sha512');
    ctx.update(i & 1 ? Pseq : C);
    if (i % 3) ctx.update(Sseq);
    if (i % 7) ctx.update(Pseq);
    ctx.update(i & 1 ? C : Pseq);
    C = ctx.digest();
  }

  // Codificación base-64 propia de crypt
  const orden = [
    [0, 21, 42], [22, 43, 1], [44, 2, 23], [3, 24, 45], [25, 46, 4], [47, 5, 26], [6, 27, 48],
    [28, 49, 7], [50, 8, 29], [9, 30, 51], [31, 52, 10], [53, 11, 32], [12, 33, 54], [34, 55, 13],
    [56, 14, 35], [15, 36, 57], [37, 58, 16], [59, 17, 38], [18, 39, 60], [40, 61, 19], [62, 20, 41],
  ];
  let texto = '';
  const b64 = (b2, b1, b0, n) => {
    let w = (b2 << 16) | (b1 << 8) | b0;
    for (let k = 0; k < n; k++) { texto += ALFABETO[w & 0x3f]; w >>= 6; }
  };
  for (const [a, b, c] of orden) b64(C[a], C[b], C[c], 4);
  b64(0, 0, C[63], 2);

  const prefijo = rondasExplicitas ? `$6$rounds=${rondas}$` : '$6$';
  return `${prefijo}${S.toString('utf8')}$${texto}`;
}

function salAleatoria() {
  const bytes = crypto.randomBytes(16);
  return Array.from(bytes, (b) => ALFABETO[b & 0x3f]).join('');
}

function probar() {
  // Vectores de prueba de la especificación de Drepper
  const casos = [
    ['Hello world!', 'saltstring', 5000, false,
      '$6$saltstring$svn8UoSVapNtMuq1ukKS4tPQd8iKwSMHWjl/O817G3uBnIFNjnQJuesI68u4OTLiBFdcbYEdFCoEOfaS35inz1'],
    ['Hello world!', 'saltstringsaltstring', 10000, true,
      '$6$rounds=10000$saltstringsaltst$OW1/O6BYHV6BcXZu8QVeXbDWra3Oeqh0sbHbbMCVNSnCM/UrjmM0Dp8vOuZeHBy/YTBmSK6H9qs/y3RnOaw5v.'],
    ['This is just a test', 'toolongsaltstring', 5000, true,
      '$6$rounds=5000$toolongsaltstrin$lQ8jolhgVRVhY4b5pZKaysCLi0QBxGoNeKQzQ3glMhwllF7oGDZxUhx1yxdYcz/e1JSbq3y6JMxxl8audkUEm0'],
  ];
  let ok = true;
  for (const [p, s, r, ex, esperado] of casos) {
    const obtenido = sha512Crypt(p, s, r, ex);
    const bien = obtenido === esperado;
    ok = ok && bien;
    console.log(`${bien ? 'OK   ' : 'FALLA'} ${obtenido}`);
  }
  process.exit(ok ? 0 : 1);
}

// Windows (.NET Process) antepone una marca BOM a la entrada estándar; se
// quita junto con el salto de línea final.
function limpiar(texto) {
  return texto.replace(/^﻿/, '').replace(/\r?\n$/, '');
}

if (process.argv.includes('--probar')) {
  probar();
} else if (process.argv.includes('--verificar')) {
  // node hash_contrasena.js --verificar '$6$sal$hash'   (contraseña por stdin)
  const hash = process.argv[process.argv.indexOf('--verificar') + 1] || '';
  let entrada = '';
  process.stdin.setEncoding('utf8');
  process.stdin.on('data', (d) => { entrada += d; });
  process.stdin.on('end', () => {
    const sal = hash.split('$')[2] || '';
    const ok = sha512Crypt(limpiar(entrada), sal) === hash;
    console.log(ok ? 'OK' : 'NO COINCIDE');
    process.exit(ok ? 0 : 1);
  });
} else {
  let entrada = '';
  process.stdin.setEncoding('utf8');
  process.stdin.on('data', (d) => { entrada += d; });
  process.stdin.on('end', () => {
    const contrasena = limpiar(entrada);
    if (!contrasena) {
      console.error('No se recibió ninguna contraseña.');
      process.exit(1);
    }
    process.stdout.write(sha512Crypt(contrasena, salAleatoria()));
  });
}
