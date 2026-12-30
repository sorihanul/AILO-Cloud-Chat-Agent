// Version 1. Bump the index marker in catalog.js when changing membership.
// A bit describes a subject in an indexed goal, never permission to use it.
function workTopics() {
  'use strict'
  const subjects=[
    ['논문','학술 원고','학술지 원고','연구 원고','paper','manuscript'],
    ['데이터셋','데이터 세트','표 데이터','csv','dataset'],
    ['배포본','배포 파일','릴리스','배포 패키지','release','installer'],
    ['번역문','번역본','번역 결과','translated text','translation'],
    ['음원','오디오','믹스다운','음향 파일','audio','soundtrack'],
    ['스프레드시트','계산표','엑셀','통합 문서','spreadsheet','workbook'],
    ['포스터','홍보물','poster'],
    ['코드','소스 파일','소스코드','code','source file'],
    ['글꼴','폰트','서체','font'],
    ['인용문','참고문헌','서지 목록','bibliography','citations'],
    ['회의록','회의 기록','meeting minutes'],
    ['자막','subtitle','captions']
  ]
  const contains=(s,t)=>/^[a-z]/.test(t)?new RegExp('\\b'+t+'\\b','u').test(s):
    t==='코드'?/(?:^|[^가-힣]|소스)코드/u.test(s):s.includes(t)
  const domains=s=>subjects.filter(terms=>terms.some(t=>contains(s,t)))
  const mask=s=>domains(s.normalize('NFKC').toLowerCase().replace(/\s+/gu,' ').trim())
    .reduce((bits,topic)=>bits | (1<<subjects.indexOf(topic)),0)
  return {domains,subjects,mask}
}
if (typeof module !== 'undefined') module.exports = workTopics
