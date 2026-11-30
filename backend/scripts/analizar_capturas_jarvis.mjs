/**
 * Análisis visual de las capturas de la interfaz JARVIS con Gemini.
 * La clave se lee de backend/.env y nunca se imprime. Las capturas se envían
 * tal cual al proveedor; por eso deben contener solo datos ficticios.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import dotenv from 'dotenv';
import { GoogleGenAI } from '@google/genai';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const __dirname = dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: join(__dirname, '../.env') });
const apiKey = process.env.GEMINI_API_KEY?.trim();
if (!apiKey) {
  console.error('No hay GEMINI_API_KEY configurada en backend/.env.');
  process.exit(1);
}
const modelo = process.env.JARVIS_VISION_MODEL || 'gemini-3.1-flash-lite';
const carpeta = process.env.SCREENSHOT_DIR || path.join(os.tmpdir(), 'opencode', 'jarvis-ui-rediseno');
const salida = process.env.SALIDA_ANALISIS || path.join(os.tmpdir(), 'opencode', 'analisis_capturas_raw.json');
const soloImagen = process.env.SOLO_IMAGEN || '';
const prompt = `Eres revisor de interfaz. Analiza SOLO lo que veas en esta captura de DocuMind JARVIS.
No inventes funciones ni datos. Responde ÚNICAMENTE con JSON válido con estas claves:
"composicion", "jerarquia_visual", "nucleo", "paneles", "tipografia", "contraste",
"estados", "accesibilidad", "problemas" (array de hasta 5 items concretos),
"mejoras" (array de hasta 5 items concretos y aplicables), "puntaje" (entero 1-100).
Sé breve y específico; no repitas texto largo de la pantalla.`;

const ai = new GoogleGenAI({ apiKey });
const resultados = [];
for (const nombre of fs.readdirSync(carpeta).filter((item) => item.endsWith('.png') && (!soloImagen || item === soloImagen)).sort()) {
  const bytes = fs.readFileSync(path.join(carpeta, nombre));
  const contents = [{
    parts: [
      { inlineData: { mimeType: 'image/png', data: bytes.toString('base64') } },
      { text: prompt },
    ],
  }];
  try {
    const response = await ai.models.generateContent({
      model: modelo,
      contents,
      config: { responseMimeType: 'application/json', temperature: 0.2 },
    });
    const texto = String(response.text || '').trim();
    let json = null;
    try { json = JSON.parse(texto.replace(/^```json\s*|\s*```$/g, '')); } catch { json = { texto }; }
    resultados.push({ imagen: nombre, analisis: json });
    console.log(`OK ${nombre} :: ${json?.puntaje ?? 'sin-puntaje'}`);
  } catch (error) {
    resultados.push({ imagen: nombre, error: error.message });
    console.log(`ERROR ${nombre} :: ${error.message}`);
  }
}
fs.writeFileSync(salida, JSON.stringify({ modelo, resultados }, null, 2));
console.log(`RAW=${salida}`);
