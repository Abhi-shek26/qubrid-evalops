// Standalone demonstration fixtures. No project identifiers, tokens or provider calls.
export const cases = [
  {input:"Return period?",expected:"30 days"},
  {input:"Shipping?",expected:"Free"}
];
export const runs = [
  {name:"Approved baseline",version:"v1",model:"Support A",answers:["30 days","Free"],ms:310,usd:0.012},
  {name:"Policy regression",version:"v2",model:"Support B",answers:["60 days","Free"],ms:190,usd:0.008},
  {name:"Corrected prompt",version:"v3",model:"Support B",answers:["30 days","Free"],ms:215,usd:0.009}
];
function score(answers:string[]){
  return 100*cases.filter((c,i)=>answers[i]===c.expected).length/cases.length;
}
export function evaluate(index:number,drop:number){
  const run=runs[index];
  const quality=score(run.answers);
  const delta=quality-score(runs[0].answers);
  return {...run,quality,delta,passed:delta>=-drop};
}
