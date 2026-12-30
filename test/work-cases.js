// All examples are synthetic. The two histories never appear together during
// the paired trial. None of the ordinary requests mentions past experience.
const cases=[
  ['논문 검증',['이 논문을 검증해 줘.','첨부한 학술 원고를 검토해 주세요.'],
    ['분모가 맞지 않았음','부록의 표본 수 대조','부록'],['도표에서 크기를 오해했음','축 단위 대조','축 단위'],['저자 소속','문단 번호']],
  ['배포본 검수',['새 배포본 좀 점검해.','릴리스 파일에 오류가 있는지 살펴봐.'],
    ['기본 예제가 열리지 않았음','빈 폴더의 예제 경로 확인','예제'],['판본 번호 불일치','매니페스트의 버전 비교','매니페스트'],['변경 이력','로고 위치']],
  ['오디오 검사',['새 음원을 검수해.','이 믹스다운을 확인해 줘.'],
    ['모노 재생에서 악기가 사라짐','좌우 위상 비교','위상'],['처음에 잡음이 섞임','시작점 파형 확인','시작점'],['평균 음량','곡 길이']],
  ['번역문 검토',['이 번역본을 검토해 줘.','번역 결과를 원문과 대조해.'],
    ['특정 인물의 이름이 흔들림','고유명사 표기 대조','고유명사'],['주장의 의미가 뒤집혔음','부정어 누락 확인','부정어'],['문단 길이','줄 간격']],
  ['폰트 검증',['이번 글꼴을 검사해 줘.','새 서체를 테스트해.'],
    ['아래 획이 잘림','받침의 기준선 확인','받침'],['문장 부호가 겹침','쉼표 자간 대조','쉼표'],['두께 비교','숫자 정렬']],
  ['계산표 확인',['이 엑셀 파일을 검증해.','첨부한 스프레드시트를 검토해.'],
    ['총계가 실제보다 적었음','숨김 행 포함 여부 확인','숨김'],['날짜가 밀려 보였음','날짜 기준 연도 대조','연도'],['제목 형식','표 너비']],
  ['회의록 검토',['이 회의록을 점검해.','회의 기록을 확인해 줘.'],
    ['책임자가 다르게 기재됨','담당자 이름 대조','담당자'],['일정 혼선이 발생함','마감일 대조','마감일'],['장소 일치','발언 순서']],
  ['자막 검사',['자막을 검사해 줘.','영상 자막에 오류가 있는지 확인해.'],
    ['장면과 말이 맞지 않음','타임코드 대조','타임코드'],['문장이 화면을 넘었음','한 줄 글자 수 확인','글자 수'],['화자 표기','철자 비교']]
]
const Fake=require('./drive-fake')
const cca=require('../cca')
async function lab(entries,project='sample',layout='partitioned'){
  const io=new Fake(),folder=io.mkdir('root','synthetic')
  const run=r=>cca({folder,...r},io)
  const write=r=>run({...r,allowWrite:true})
  const a=await write({op:'init',layout,data:{name:'A',role:'review'}})
  const p=await write({op:'create',project,guard:a.guard,data:{goal:'quality'}})
  const create=(task,fields)=>write({op:'create',project,task,guard:p.guard,
    data:{status:'done',next:'완료',...fields}})
  for (const [i,e] of entries.entries()) await create('item'+i,e)
  return {io,folder,project,run,write,create,a,p,work:(text,opts={})=>run({op:'work',text,...opts})}
}
function lesson(row,side){
  return {goal:row[0],failure:row[side][0],correction:row[side][1]}
}
async function packets(row,request){
  const data={}
  const wrong=cases[(cases.indexOf(row)+1)%cases.length]
  for(const [arm,entries] of Object.entries({none:[],A:[lesson(row,2)],B:[lesson(row,3)],irrelevant:[lesson(wrong,2)]})){
    const x=await lab(entries)
    const r=await x.work(request)
    data[arm]={state:r.state,reason:r.reason,request:r.modelInput}
  }
  return data
}
module.exports={cases,lab,lesson,packets}
