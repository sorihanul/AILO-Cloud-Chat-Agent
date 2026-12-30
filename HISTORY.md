# 지난번 결정과 지금의 결정 비교하기

현재 할 일만 필요하면 [최신 기록](WORKSPACE.md)을 여세요. 결정이 달라진 이유가 궁금할 때는 변경 전후에 저장한 메모와 출처를 함께 확인하세요.

> ‘여행기’의 교정 작업에서 다음 할 일이 언제 바뀌었는지 찾아 줘. 바뀌기 전과 후의 내용을 보여 주고, 이유가 기록되어 있으면 같이 알려 줘.

‘3장 문장 다듬기’가 ‘4장 첫 문단 다듬기’로 바뀐 시점은 기록에서 찾을 수 있습니다. 교정을 실제로 마쳤는지는 완료 메모나 원고를 따로 확인해야 합니다.

## 개발자용 비교 방법

[변경 시점 찾기](#판단이-바뀐-시점-찾기) · [여러 작업 비교](#여러-작업의-최신-기록을-대조하기) · [이전 버전 호환성](#이전-판본에서-넘어올-때)

[휴대용판](cloud-agent-portable.js)이나 [복구판](cloud-agent-recovery.js)에서 선택한 작업의 과거 판본과 현재 판본을 나란히 읽습니다. 모델 호출과 저장이 필요 없습니다. 기본 복귀에는 이 절차를 추가하지 않습니다.

## 현재 상태가 궁금할 때

[인계 안내](HANDOFF.md)를 따라 수신하고 `view.record()`를 사용하세요. 원본을 다시 설명하는 과정에서 작업 이름이나 출처가 바뀌는 일을 줄입니다. 과거 메모와 결정 이유를 검토할 때는 `view.modelInput`과 필요한 원문을 함께 확인합니다.

## 결정의 변화가 궁금할 때

다음 예시는 호스트의 비동기 함수에서 실행합니다. 판본 번호는 작업 자체의 번호입니다. 대화 기록은 별도의 판본을 가집니다.

~~~js
const connect = require('./cloud-agent-portable.js')
const read = connect(tools, folderUrl)
const focus = {project:'문헌', task:'검증'}
const {task} = await read({op:'boot', ...focus})
if (task.rev > 1) {
  const result = await connect.compareHistory(read, {
    ...focus, revisions:[task.rev - 1]
  })
  console.log(result.previous, result.current, result.comparisons)
}
~~~

과거 판본은 1~8개를 서로 다르게 지정합니다. 현재 판본은 자동으로 포함합니다. 이전 선택과 다음 선택 사이의 `omittedRevisions`는 표시하지 않은 중간 판본 수입니다. `differingFields`는 두 지점의 상태, 목적, 결정, 확인 결과, 근거 목록, 당시 가능한 행동을 대조합니다. 두 지점의 값이 같더라도 중간에 여러 번 취소하고 다시 시작했을 수 있습니다.

가령 4판에는 “사본 4의 1~8쪽에 부록 B가 없음”, 5판에는 “사본 5의 9쪽에 부록 B가 있음”이 기록될 수 있습니다. 먼저 대상과 출처를 읽어 어느 사본에 관한 판단인지 확인하세요. 출처를 기록하는 기능만으로 해당 자료의 내용이 입증되지는 않습니다. 메모 전문이 필요하면 작업은 `inspect`, 현재 대화는 `resume`으로 직접 읽습니다.

`recordedNext`는 그 판본에서 제시할 수 있었던 다음 행동입니다. 보류·취소·완료 때는 null입니다. 이전 판본의 행동을 실행하지 마세요. 현재 판본도 별도 승인이 필요합니다. 비교 결과의 `authority`는 항상 false입니다.

## 판단이 바뀐 시점 찾기

~~~js
const first = await connect.decisionChanges(read, {
  ...focus, fields:['decision','finding']
})
const later = await connect.decisionChanges(read, {
  ...focus, fields:['decision','finding'], since:first.cursor
})
~~~

선택한 항목에서 실제로 기록값이 바뀐 단계가 `changes`에 들어갑니다. A → B → A의 두 변화가 모두 남습니다. 기본은 상태·목적·결정·확인 결과·근거 목록·당시 다음 행동입니다. 문장 의미의 동등성은 판단하지 않습니다. 첫 조회는 최대 최근 100개 연결을 읽고 더 앞의 미검사 판본 수를 `earlierUnexamined`에 표시합니다.

다음부터는 같은 작업의 검증한 판본 번호와 지문이 담긴 `cursor`를 `since`로 넘기세요. 기준이 맞으면 그 지점까지만 읽습니다. 값이 바뀌지 않은 중간 판본도 연결 확인을 위해 검사합니다. 100단계를 넘어가면 `HISTORY_WINDOW_EXCEEDED`로 중단합니다. 기준 지문이 바뀌었거나 폴더를 이전했다면 새 기준을 명시적으로 잡습니다. 100단계 밖을 확인할 때는 범위와 자료를 선택해 별도로 비교하세요.

## 새 세션에서 판단을 이어받을 때

예를 들어 10월의 자료 A에는 부록이 없었다고 기록했습니다. 11월에 새 자료를 받지 못했다면 확인했던 사실은 남고, 11월에도 부록이 없는지는 다시 확인해야 합니다. 같은 인계표로 두 시각을 대조할 수 있습니다.

~~~js
const connect = require('./cloud-agent-portable.js')
const read = connect(tools, folderUrl)
const focus = {project:'문헌', thread:'검토A'}
// 보내는 쪽에서 발급합니다. 받는 쪽은 같은 폴더와 대화를 독립적으로 연결합니다.
const ticket = await connect.handoff(read, focus).send()
const request = {subject:'부록', scope:'자료 A'}
const first = await connect.reviewHandoff(read, focus, ticket, {
  ...request, at:'2026-10-31T23:59:59.999Z'
})
const later = await connect.reviewHandoff(read, focus, ticket, {
  ...request, at:'2026-11-01T00:00:00.000Z', since:first.cursor
})
~~~

실제 사용 시 `at`에 검토할 UTC 시각을 밀리초까지 명시합니다. 업무에 따라 대상과 범위를 정하고, 작업을 직접 지정하려면 `focus`에 `project`와 `task`를 넣습니다. 다음 세 항목을 구별하세요.

- `record`와 `changes`는 현재 기록과 판본 사이의 변경 내역입니다. 승인되지 않은 내용이 들어 있을 수 있습니다. 인계표가 낡았으면 현재 원본을 확인하고 새 표를 발급합니다. 이전 작업의 `cursor`가 여전히 같은 이력에 속할 때만 `since`로 넘깁니다.
- `review`에서 당시 기록값과 검토 시각에 적용되는 값을 따로 읽습니다. 만료 시 `recordedState`는 그대로이고 `applicableState`는 null입니다. 변경 내역이 비어도 적용 여부는 달라질 수 있습니다. 기간은 시작을 포함하고 끝을 제외합니다.
- 모델에 짧게 전달하려면 `modelInput`만 선택합니다. 대상과 범위가 맞고 기간 안에 있을 때만 확인 결과가 들어갑니다. 이전 메모와 행동 제안은 제외합니다. `reviewRequired`가 참이면 근거를 다시 확인합니다. 출처 표기는 자료의 실제 내용과 별도로 검증하세요.

수신 시 인계표, 이력의 마지막 지문, 종료 시 인계표를 대조합니다. 도중에 작업이나 대화가 바뀌면 검토를 중단합니다. 잘못된 기준이나 100단계를 넘긴 기준은 임의로 버리지 않습니다. 동시 쓰기를 막거나 모델 응답 이후의 상태를 보장하지 않습니다. 실행 전에는 최신 상태와 실제 권한을 확인하세요.

일반 복귀에 이 검사를 매번 붙이면 비용이 늘어납니다. 현재 값만 필요하면 `view.record()`, 적용 기간만 필요하면 [view.reviewFinding](HANDOFF.md)을 선택하세요. 이력까지 필요한 때에만 통합 검토를 사용합니다.

## 같은 기록을 여러 기준 시각에 대조하기

같은 요청에서만 검증 구간을 공유합니다. `times`에 엄격한 오름차순 UTC 시각 2~16개를 지정합니다. 이전 검토가 없으면 `since`를 생략합니다.

~~~js
const result = await connect.reviewMoments(read, focus, ticket, {
  ...request, since:first.cursor,
  times:['2026-10-31T23:59:59.999Z','2026-11-01T00:00:00.000Z']
})
for (const {review} of result.moments) console.log(review.at, review.applicableState)
~~~

시각별로 현재 판본의 명시된 기간을 대조합니다. 그 당시 어느 판본이 저장돼 있었는지는 이력에서 따로 확인합니다. 다음 요청에서는 다시 원본을 확인합니다.

## 여러 작업의 최신 기록을 대조하기

~~~js
const report = await connect.compareTasks(read, {
  project:'문헌', tasks:['교정','검수'], subject:'부록', scope:'자료 A',
  at:'2026-10-31T23:59:59.999Z'
})
~~~

하나의 프로젝트 안에서 1~8개 작업을 지정합니다. 요청 목록의 모든 작업을 읽고 역순으로 다시 확인합니다. 작업이나 상위 판본이 바뀌거나 읽을 수 없는 작업이 있으면 전체 검토를 중단합니다. 원격 동시 편집을 잠그지 않습니다.

| status | 지정한 범위에서 확인한 상태 |
|---|---|
| single | 한 건만 요청했고 그 기록을 적용할 수 있음 |
| consistent | 둘 이상 모두 적용 가능하며 값이 같음 |
| partial | 일부만 적용 가능해 전체 판단을 유보함 |
| conflict | 적용 가능한 기록 안에 반대 값이 함께 있음 |
| unresolved | 적용 가능한 기록이 없음 |

`items`는 사람이 검토할 원래 판단과 근거 표기를 포함합니다. `sourceLabels`는 적용 가능한 출처 표기를 정확히 같은 문자열끼리 묶습니다. 서로 다른 출처명도 같은 원문을 가리킬 수 있습니다. 다수결로 채택하지 않습니다. `modelInput`은 작업별 적용값과 사유만 담으며, 마지막 세 상태에서 전체 적용값은 null입니다. 기록의 적용 여부만 검사하고 근거 문서의 진위는 평가하지 않습니다.

## 질문에서 작업을 선택하기

자주 쓰는 대상과 범위, 확인할 작업을 호스트에서 지정합니다. 후보는 한 프로젝트에 최대 32개, 별칭은 항목당 최대 8개입니다. 같은 대상과 범위는 한 묶음으로 등록합니다.

~~~js
const input = {
  project:'문헌', at:'2026-10-31T23:59:59.999Z',
  question:'자료 A의 별첨은 확인됐어?',
  routes:[
    {subject:'부록', subjectNames:['별첨'], scope:'자료 A', tasks:['교정','검수']},
    {subject:'부록', subjectNames:['별첨'], scope:'자료 B', tasks:['재검토']}
  ]
}
const plan = connect.selectReview(input)
if (plan.state === 'selected') {
  const answer = await connect.reviewQuestion(read, input)
  console.log(answer.comparison.status)
}
~~~

`selectReview`는 로컬에서 후보를 찾습니다. `reviewQuestion`은 한 쌍으로 좁혀지면 해당 작업만 대조하고, 선택할 수 없으면 Drive를 읽지 않고 `clarify`와 사유를 반환합니다. 질문으로 프로젝트·검토 시각·접근 권한을 설정할 수 없습니다. 검사에 사용할 시각을 별도로 지정하세요.

현재 지원 범위는 등록한 명칭과 별칭, 일부 한국어 조사와 영어 단어 경계, 일부 제외 표현입니다. 권한 검사나 일반적인 의도 판별에는 사용할 수 없습니다. 표에 없는 대상, 복합 부정, 날짜가 섞인 표현은 잘못 해석될 수 있습니다. 허용된 작업만 후보로 등록하고 중요한 판단은 선택된 목록과 원문을 확인하세요.

## 여러 작업을 다른 모델에 넘길 때

휴대용판 또는 복구판에서 위의 질문 선택 예시를 이어서 사용합니다. 송신자는 번호표만 넘기고, 수신자는 자신이 등록한 대상과 작업 목록에서 출발합니다. 아래 예시의 두 연결은 같은 비공개 폴더를 엽니다.

~~~js
const sent = await connect.reviewExchange(read, input)
if (sent.state !== 'reviewed') return sent
const ticket = JSON.parse(JSON.stringify(sent.ticket))

// 수신자가 직접 확인한 프로젝트, 명칭, 작업 목록, 검토 시각을 넣습니다.
const receiver = connect(tools, folderUrl)
const local = {...input, at:'2026-11-01T00:00:00.000Z'}
const view = await connect.reviewExchange(receiver, local, ticket)
if (view.state !== 'reviewed') return view

// 지금의 판정만 필요하면 회신을 기다리지 않고 바로 호출합니다.
const report = await view.confirm()
const display = {status:report.status, value:report.applicableState, at:report.at}
~~~

양쪽에 허용된 작업만 등록해야 합니다. 인계표에는 프로젝트·대상·범위·작업 이름 및 판본 지문이 포함됩니다. 인계표도 비공개로 다루세요. 인계표가 있더라도 수신자의 접근 권한과 선택한 작업 순서가 맞아야 합니다. 다른 대상을 가리키면 `INVALID_REVIEW_TICKET`, 판본이 바뀌면 `REVIEW_CHANGED`로 중단됩니다. 새 원문을 확인한 후 필요한 경우 새 표를 발급합니다. 검토 시각은 수신자가 다시 정합니다. 같은 판본도 적용 기간이 끝나면 값이 비워집니다.

모델이 설명을 덧붙일 때는 `view.modelInput`만 전달하고, 필요한 상태와 적용값을 별도 두 필드로 받아 대조할 수 있습니다. 모델을 직접 연결하거나 과금을 발생시키는 기능은 포함하지 않습니다.

~~~js
// 모델 회신을 별도로 검사할 때만 원본 JSON을 그대로 전달합니다.
const verdict = await view.verify(hostReply)
if (!verdict.match || !verdict.current) return {state:'review-required'}
// 앞에서 만든 화면은 대기 중 만료될 수 있습니다.
const latest = await view.confirm()
return {status:latest.status, value:latest.applicableState, at:latest.at}
~~~

- `confirm()`은 원본을 다시 연 뒤 호스트 시계로 유효기간을 평가합니다. 결과와 근거 항목은 수정할 수 없습니다. 검토 시점의 기록은 `view.comparison`에 남습니다. [표시 예제와 보류 조건](OPERATIONS.md)을 참고하세요.
- JSON 문자열은 중복 필드와 65,536 UTF-16 코드 단위를 넘는 입력을 거부합니다. 파싱이 끝난 객체에서는 중복 필드를 검사할 수 없습니다.
- 답이 다르면 추가 조회 없이 `match:false, current:null`입니다. 상태나 철자를 유사하다는 이유로 자동 교정하지 않습니다.
- 답이 맞으면 작업별 원본을 다시 열어 지문을 확인합니다. 검토 중 변경이나 접근 실패는 예외로 반환합니다. 오래된 값으로 이어서 처리하지 마세요.
- `current:true`는 지정한 검토 시각에 대한 판정과 재조회한 판본에만 적용됩니다. 질문의 의미, 설명 문장, 외부 근거의 진위나 실행 권한을 검증하지 않습니다. 대기 중 적용 시각이 달라졌다면 새 시각으로 다시 검토합니다.

## 확인 범위와 비용

| 확인 표시 | 검사한 범위 |
|---|---|
| current | 현재 원본을 시작과 종료 시 대조 |
| linked | 100단계 이내의 과거 판본까지 연결을 따라 대조 |
| snapshot-only | 100단계를 넘는 과거 파일 한 건의 지문을 확인. 사이의 연결은 미확인 |
| full-history | 같은 연결에서 전체 폴더의 남은 기록과 연결을 검사한 뒤 선택한 판본을 추출 |

여러 판본을 한 번에 요청하면 겹치는 목록 조회를 줄일 수 있습니다. 먼 판본 사이의 연결을 확인할 때는 전체 검사를 선택하세요. [이력 복원 시험](TESTS.md)에서 세 가지 저장 방식의 동작을 확인할 수 있습니다.

~~~js
const review = await connect.compareHistory(read, {
  ...focus, revisions:[1, 4], full:true
})
~~~

현재 작업이 5판 이상인 예시입니다. 전체 검사는 메모리에서 전체 폴더의 백업 자료를 구성합니다. 다른 작업의 자료도 읽으므로 권한과 비용을 먼저 확인하세요. 결과에는 선택한 작업의 비교 정보만 포함됩니다. 백업을 새 파일로 저장하지 않습니다. 다른 파일에 오류가 있으면 전체 검사가 중단될 수 있습니다. 완전히 사라진 기록은 별도로 보존한 백업이나 영수증과 대조해야 합니다.

읽는 사이 현재 판본·프로젝트·개체가 바뀌거나 자료가 손상되면 비교를 중단합니다. 최신 상태를 다시 확인하고 비교 대상을 선택하세요. 동시 편집을 잠그지 않습니다.

## 이전 판본에서 넘어올 때

- 기존 자료는 그대로 읽습니다. 과거 판본에 확인 결과가 없으면 `unrecorded`로 표시합니다. 이전 메모를 자동으로 분류하지 않습니다.
- v3.5.1부터 작업을 재개할 때 같은 요청에 `next`를 명시합니다. v3.6.0부터 `finding`을 저장하려면 같은 폴더의 도구를 모두 v3.6.0 이상으로 맞춥니다.
- 범위와 적용 기간은 v4.2.0 이상이 필요합니다. 같은 폴더를 쓰는 프로그램을 먼저 갱신하세요. v4.0.0이 새 필드를 만나면 `BAD_FINDING`으로 중단하는 경우를 재현했습니다.
- 다른 폴더로 이동한 뒤에는 이전 [인계표](HANDOFF.md)를 다시 사용하지 않습니다. 새 위치에서 발급합니다. 기존 기록을 자동 이전하거나 수정하지 않습니다.
