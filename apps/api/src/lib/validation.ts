export function matchOutputs(cases: {input:string}[], rows: {input:string,output:string}[]) {
  const byInput = new Map(rows.map(row=>[row.input,row.output]));
  if (byInput.size!==rows.length || rows.length!==cases.length ||
      new Set(cases.map(c=>c.input)).size!==cases.length ||
      cases.some(c=>!byInput.get(c.input)?.trim())) {
    throw new Error("Provide one non-empty response per unique dataset input, with no extra rows.");
  }
  return cases.map(c=>byInput.get(c.input)!);
}

export function compatibleBaseline(
  candidate:{snapshot:string|null,id:string,qualityScore:number|null}|null,suite:unknown
) {
  if (!candidate?.snapshot || candidate.qualityScore==null) return null;
  const previous = JSON.parse(candidate.snapshot);
  return JSON.stringify(previous.suite)===JSON.stringify(suite)
    ? {id:candidate.id,qualityScore:candidate.qualityScore} : null;
}
