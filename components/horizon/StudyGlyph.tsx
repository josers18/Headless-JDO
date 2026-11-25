// Observatory drawings from the approved study, in its original 24-unit viewBox.
const marks = {
  modelChip:'M6 6h12v12H6z M9 3v3 M15 3v3 M9 18v3 M15 18v3 M3 9h3 M3 15h3 M18 9h3 M18 15h3 M9 9h6v6H9z',
  agentSpark:'M10 3l2.1 6.1L18 11l-5.9 2.1L10 19l-2-5.9L2 11l6-1.9z M19 2l1 3 3 1-3 1-1 3-1-3-3-1 3-1z',
  coworkers:'M3 4h13v9H8l-4 3v-3H3z M17 8h4v10h-2v3l-5-3h-4v-3',
  home:'M2 11 12 3l10 8 M5 10v11h14V10 M10 21v-7h4v7',
  education:'M2 9 12 4l10 5-10 5z M6 12v5q6 5 12 0v-5 M22 9v8',
  career:'M3 8h18v12H3z M8 8V5h8v3 M3 12q9 5 18 0 M11 13h2v3h-2z',
  brief:'M2 18h20 M4 21h16 M6 15a6 6 0 0 1 12 0 M12 3v3 M3 8l2 2 M21 8l-2 2',
  pipeline:'M3 20V5 M3 20h18 M7 16v-4h3v4z M13 16V9h3v7z M19 16V5h2v11z',
  deposit:'M3 17h18 M5 20h14 M4 13l5-5 4 3 7-8 M15 3h5v5',
  signals:'M2 13h4l3-8 5 15 3-9 2 2h3',
  life:'M5 20Q4 7 19 4q2 14-11 14 M5 20l10-11',
  queue:'M3 5h3v3H3z M10 6h11 M3 11h3v3H3z M10 12h8 M3 17h3v3H3z M10 18h5',
  calendar:'M3 6h18v15H3z M3 11h18 M7 3v5 M17 3v5 M7 15h3',
  write:'M4 16 16 4l4 4L8 20l-5 1z M13 7l4 4',
  activity:'M12 3a9 9 0 1 1-8 5 M2 4v5h5 M12 7v5l4 2',
  ask:'M3 4h18v12H9l-5 4v-4H3z M7 8h10 M7 12h6',
  case:'M3 7h7l2 3h9v10H3z',
  email:'M2 5h20v14H2z M3 6l9 7 9-7',
  task:'M4 3h16v18H4z M7 12l3 3 7-7',
  call:'M7 3 4 4q-3 10 12 17l4-2-1-4-4-1-2 2q-4-2-6-6l2-2z',
  mic:'M9 5a3 3 0 0 1 6 0v6a3 3 0 0 1-6 0z M5 10v1a7 7 0 0 0 14 0v-1 M12 18v3 M8 21h8',
  database:'M3 6a9 3 0 1 0 18 0 9 3 0 1 0-18 0 M3 6v12c0 4 18 4 18 0V6 M3 12c0 4 18 4 18 0',
  clock:'M12 3a9 9 0 1 1 0 18 9 9 0 1 1 0-18 M12 7v6l4 2',
  alert:'M12 3 2 20h20z M12 9v5 M12 17v.5',
  check:'M3 12l6 6L21 5'
} as const;
const markTone = {home:'jade',education:'lilac',career:'gold',deposit:'jade',pipeline:'blue',calendar:'blue',case:'lilac',task:'gold',life:'jade',email:'blue',call:'jade',check:'jade',alert:'gold'} as const;

export type StudyMark = keyof typeof marks;
export function StudyGlyph({kind}: {kind: StudyMark}) {
  const tone = kind in markTone ? markTone[kind as keyof typeof markTone] : "neutral";
  return <svg className={`glyph ${tone}`} aria-hidden="true" focusable="false" viewBox="0 0 24 24"><path d={marks[kind]}/></svg>;
}
