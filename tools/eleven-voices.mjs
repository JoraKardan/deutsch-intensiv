// Vocile ElevenLabs (prin CyHUB) folosite în proiect. În lecții: `"voice": "eleven:Tom"`.
// Distribuția (aleasă la testul din 2026-11-27) e descrisă în CLAUDE.md.
export const ELEVEN_VOICES = {
  // narator: expresii, exemple, tabele, Esențiale
  Jane: 'RILOU7YmBhvwJGDGjNmP', // Professional Audiobook Reader
  // Flensburg
  Tom: 'DYkrAHD8iwork3YSUBbs', // Radu — Conversations & Books
  Bella: 'hpp4J3VqNfWAUOO0d1Us', // Valentina — Professional, Bright, Warm
  Brian: 'nPczCjzI2devNBz1zQrb', // Jens — Deep, Resonant
  Tiffany: '6aDn1KB0hjpdcocrUkmq', // Kasia — Natural and Welcoming
  Finn: 'vBKc2FfBKJfcZNyEt1n6', // Ole — Youthful, Eager
  Cassidy: '56AoDkrOh6qfVPDXZ7Pt', // Frau Hansen — Crisp, Direct and Clear
  Koraly: 'sH0WdfE5fsKuM2otdQZr', // Frau Jensen — Soft-spoken and Gentle
  // Köln
  Angela: 'FUfBrNit0NNZAwb58KWH', // Lena — Conversational and Friendly
  Matthew: 'IjnA9kwZJHJ20Fp7Vmy6', // Tom (coleg) — Casual, Friendly
  Jeff: 'gs0tAILXbY5DNrJrsM6F', // Herr Krause — Classy, Resonating
  'Spuds Oxley': 'NOpBlnGInO9m6vDvFkFC', // Herr Weber — Wise and Approachable
  Hope: 'tnSpp4vdxKPjI9w0GnoV', // Sophie — upbeat and clear
  Juniper: 'aMSt68OGf4xUZAnLpTU8', // Frau Becker — Grounded and Professional
  // personaje secundare
  Theodore: 'hqfrgApggtO1785R4Fsn', // bărbați (principal)
  Leon: 'MJ0RnG71ty4LH3dvNfSd', // bărbați (al doilea)
  Adeline: '5l5f8iK3YPeGga21rQIX', // femei
  Kuon: 'B8gJV1IhpuegLxdpXFOE', // femei (a doua)
}

// Setări comune: stability 1 = vorbire uniformă, fără „teatru” (CyHUB acceptă doar 0 / 0.5 / 1).
export const ELEVEN_SETTINGS = { stability: '1', language_code: 'de', tts_version: 'v4' }
