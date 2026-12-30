# 기록이 많을 때 저장 방식 비교하기

처음에는 CCA가 정한 기본값을 사용하세요. 한 작업을 열기 위해 긴 목록을 자주 읽게 될 때만 아래 비교가 필요합니다.

| 방식 | 기록을 찾는 방법 |
|---|---|
| `flat` | 한곳에 모인 목록에서 찾습니다. |
| `partitioned` | 작업 이름에 따라 나눈 폴더에서 찾습니다. 새 휴대용판 연결로 만든 폴더의 기본값입니다. |
| `tree` | 여러 단계로 나눈 폴더를 따라갑니다. 각 목록이 작아질 수 있지만 더 많은 폴더를 열 수 있습니다. |

## 기존 파일을 옮기기 전에

휴대용판과 복구판의 `compareLayouts`로 이미 가진 기록 이름과 대표적인 조회를 비교합니다. 네트워크와 쓰기 권한이 필요 없습니다. 결과는 선택 자료입니다. 실제 이동은 [별도 빈 폴더에 복원하고 대조하는 절차](LARGE_FOLDERS.md)를 따르세요.

```js
const connect = require('./cloud-agent-portable.js')
const keys = ['profile', 'p.sample', 'p.sample.t.item0', 'p.sample.c.memo']
const work = [
  {project:'sample', task:'item0', count:2},
  {project:'sample', task:'item0', thread:'memo', ticket:true, count:1}
]
const estimate = connect.compareLayouts(keys, work, {prefer:'pages'})
console.log(estimate)
```

이미 백업을 만들었다면 `backup.archive.entries.map(entry => entry.key)`를 첫 인수로 쓸 수 있습니다. 같은 이름의 과거 판본은 한 번만 셉니다. 이 비교를 하려고 운영 저장소 전체를 새로 내려받을 필요는 없습니다.

- `work`에 작업을 바로 열거나, 대화에서 그 작업으로 돌아오는 경우를 넣습니다. 대화에 연결된 실제 작업 이름은 호출자가 지정합니다. `ticket:true`는 이전에 발급한 인계표로 수신하는 경우입니다. `count`는 같은 조건의 새 연결 횟수이며 기본은 1입니다.
- `pageSize`는 1~1000이며 기본은 1000입니다. `pages`는 입력한 횟수를 반영한 폴더 목록 요청 수이고 `rows`는 반복을 포함한 목록 항목 수입니다. `peakRows`는 한 요청에서 읽는 최대 항목 수입니다. `extraFolders`는 분류 폴더 수, `catalogPages`는 분류와 현재 위치를 전수 조사할 때의 목록 페이지 수입니다.
- `maxRows`는 한 요청의 목록 항목 한도입니다. 두 방식 모두 넘으면 `neither-fits`로 보류합니다. 한 방식만 통과하면 그 방식을 고릅니다. 둘 다 통과할 때 기본 `balanced`는 페이지·항목·추가 폴더 수 중 어느 하나도 더 나쁘지 않고 한 가지 이상 더 나은 경우만 선택합니다. 장단점이 갈리면 `choice:null`과 `tradeoff`를 반환합니다. 페이지 수나 항목 수를 우선하려면 각각 `prefer:'pages'`, `prefer:'rows'`를 지정합니다.
- 중복·고아·남은 빈 폴더가 없는 새 배치에서, 검색·주소 힌트 없이 지정한 크기까지 페이지를 채워 받는다고 가정합니다. 쓰기, 원문 다운로드, 메타데이터 조회, 과거 이력 검사, 실제 바이트와 요금은 집계에 포함하지 않습니다. 입력의 명칭과 대화 관계가 현실과 같은지, 자료가 정상인지도 검증하지 않습니다. 항목 한도를 바이트 한도로 사용하지 마세요.

작업 수가 같아도 프로젝트 분포와 이름에 따라 조회할 폴더 수가 달라집니다. 합성 자료로 비교하려면 저장소 루트에서 `node test/layout-benchmark.js`를 실행하세요.
