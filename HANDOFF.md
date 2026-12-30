# 다른 AI로 작업 이어가기

새 모델에서 [같은 폴더와 작업을 여는 것](WORKSPACE.md)으로 시작하세요. 이전 대화 전문을 복사할 필요는 없습니다. 새로운 대화에서도 CCA를 실행하고 폴더를 읽을 수 있어야 합니다.

> ‘여행기’ 프로젝트의 ‘초고’ 대화를 열고, 남겨 둔 다음 할 일과 아직 결정하지 않은 내용을 구분해 줘. 지금은 확인만 해.

지난번과 **정확히 같은 기록**을 읽었는지 확인해야 한다면 인계표를 사용하세요. 인계표는 당시 작업과 버전을 가리킵니다. 원본이 바뀌었다면 차이를 먼저 확인하세요. 폴더를 옮겼다면 [새 위치에서 확인](PORTABLE.md)하고 인계표도 다시 만드세요.

## 개발자용 인계 절차

[보내기](#1-보낼-때) · [새 대화에서 받기](#2-새-대화에서-받을-때) · [결정 이력 확인](HISTORY.md)

읽기 전용판도 `connect.handoff`를 포함합니다. 인계표가 있으면 새 읽기 연결에서 대상 작업과 대화 경로를 함께 찾습니다. 지문 네 개와 작업 이름·상태·대화의 연결을 원문에 대조하고, 사용 직전에 대화 파일을 재확인합니다. 불일치 시 이전 인계표를 무시하고 임의로 최신 작업을 열지 않습니다.

인계표를 미리 만들어 둔 경우에만 수신 단계가 짧아집니다. 한 번 열기 위해 새로 인계표부터 만들면 조회가 늘어나므로 일반적인 첫 질문은 그대로 `start`를 사용하세요.

## 작업을 다시 열 때

`blocked`, `done`, `cancelled` 상태의 작업을 `open` 또는 `active`로 되돌리려면 같은 변경에 `next`를 포함하세요. 예를 들어 `data:{status:'active',next:'4쪽 원문 확인'}`을 전달합니다. 같은 행동을 계속할 때도 다시 적습니다. 빠뜨리면 `REOPEN_NEXT_REQUIRED`로 저장 전에 중단합니다. 연결·일괄 저장과 병합 검토도 같습니다. 기존 기록·명시적 과거 판본 복원·이력 이전은 그대로 유지합니다. 이전 도구에서 시작한 재개를 마칠 때도 원래 선택한 다음 행동을 함께 제시하세요.

## 무엇을 확인했는지 남길 때

작업 한 건의 현재 확인 결과를 선택적으로 저장합니다. 새 항목을 쓰기 전 같은 폴더를 읽고 쓰는 모든 도구를 v3.6.0 이상으로 맞추세요. 이전 판본의 엄격한 필드 검사는 새 항목을 거부할 수 있습니다. 기존 자료의 일괄 변환은 필요 없습니다.

~~~js
const data = {finding:{
  subject:'받은 사본 4에 부록 B 포함',
  state:'absent',
  source:'사본 4의 목차 및 1~8쪽 전수 확인'
}}
~~~

| 수신한 finding.state | 기록 방법 | 의미 |
|---|---|---|
| unrecorded | 항목 생략 또는 저장할 때 `unset:['finding']` | 이 판본에 구조화된 기록이 없음 |
| unknown | 대상 subject와 상태만으로도 저장 가능 | 명시적으로 판단을 유보함 |
| absent | 대상과 출처 source 필수 | 해당 범위에서 없다고 기록함 |
| present | 대상과 출처 source 필수 | 해당 범위에서 있다고 기록함 |

변경할 때는 대상·상태·출처를 한 번에 교체하세요. 다른 필드만 갱신하면 기존 확인 결과를 유지합니다. 범위가 바뀌면 명시적으로 교체하거나 지우세요. 메모에서 자동 추론하지 않습니다. 출처 문구가 있다고 외부 사실이 입증되지는 않습니다. `view.finding`은 현재 기록의 상태를 구분합니다. 기본 3항목 판독 검사는 이 값까지 채점하지 않습니다.

## 적용 범위와 기간 기록하기

범위와 기간을 기록하는 폴더는 읽기·쓰기 도구를 모두 v4.2.0 이상으로 맞춥니다. 이전 기록에는 범위와 기간을 추정해 채우지 않습니다.

~~~js
const finding = {
  subject:'부록 B 포함', scope:'국문 배포본', state:'present', source:'검수 대장 7쪽',
  validFrom:'2026-10-01T00:00:00.000Z', validUntil:'2026-11-01T00:00:00.000Z'
}
~~~

기간은 시작을 포함하고 끝은 제외합니다. 밀리초가 포함된 UTC 시각 두 개를 함께 적습니다. 판본의 기록 시각과 적용 기간은 다릅니다. 근거가 없으면 기간을 생략하고 모르는 사실은 `unknown`으로 남기세요. `unknown`에는 적용 기간을 붙이지 않습니다.

`connect.compareFindings(read, {project,task,revisions:[1,2]})`로 두 과거 판본을 현재와 각각 대조합니다. 휴대용판과 복구판에서 사용합니다. `pairs`의 각 항목은 대상·범위·출처의 표기 일치 여부, 기간이 겹치는지, 기록 간 관계를 보여 줍니다. 표기는 정확히 일치해야 합니다. 알 수 없는 사실은 `unresolved`, 비교에 필요한 범위나 기간이 빠졌으면 `needs-context`로 둡니다. 범위가 같고 기간이 겹치는 반대 기록은 `opposed`로 표시합니다. 기록 정정일 수 있으므로 자동으로 한쪽을 채택하지 않습니다. 출처 이름이 달라도 독립 근거라고 단정할 수 없습니다.

## 저장한 판단을 지금 사용할 수 있는지 검토하기

~~~js
const review = await view.reviewFinding({
  subject:'부록 B 포함', scope:'국문 배포본', at:'2026-11-01T00:00:00.000Z'
})
~~~

기준 시각은 호스트가 직접 정합니다. 작업과 대화의 최신 판본을 다시 확인하기 때문에 원격 조회가 추가됩니다. 읽은 이후에 판본이나 접근 조건이 달라졌으면 중단합니다. 판본이 같아도 기간을 벗어나면 `applicableState`를 null로 두며 `recordedState`는 보존합니다. 이 예시의 시각은 종료 시각과 같아 `expired`입니다.

| reason | 해석 |
|---|---|
| unrecorded / unknown | 기록 없음 / 판단 유보 |
| different-subject / different-scope | 다른 대상 / 다른 적용 범위 |
| scope-unspecified / period-unspecified | 비교할 범위 / 기간이 지정되지 않음 |
| not-yet-valid / expired | 적용 전 / 기간 종료 |
| in-window | 같은 대상·범위에서 명시한 기간 안에 있음 |

`reviewRequired:false`는 대상·범위·시간 대조만 통과했다는 뜻입니다. 출처의 진실성, 이후 외부 사정, 사용자의 실행 승인은 확인하지 않습니다. 현재 판단을 근거로 쓰기 전에 필요한 재조사와 권한 확인을 별도로 진행하세요.

## 1. 보낼 때

기본판과 [handoff.js](handoff.js)를 함께 쓰거나 [cloud-agent-portable.js](cloud-agent-portable.js) 하나만 사용합니다. 예시는 호스트의 비동기 함수 안에서 실행합니다.

~~~js
const connect = require('./cloud-agent-portable.js')
const focus = {project:'문헌', thread:'검토A'}
const read = connect(tools, folderUrl)
const sender = connect.handoff(read, focus)
const ticket = await sender.send()
const contents = JSON.stringify(ticket)
~~~

기본판이나 호환되는 이전 판본으로 보내려면 `require('./handoff.js')(read, focus)`를 사용합니다. 대화 연결이 없을 때는 `{project,task}`로 지정합니다. 인계 정보에는 프로젝트와 작업 이름, 대화 이름, 현재 상태와 지문이 포함됩니다. 비공개로 보관하세요. 제어용 폴더 ID, 본문과 실행 권한을 담지 않습니다.

## 2. 새 대화에서 받을 때

이전 지시를 실행하지 않습니다. 사용자가 지정한 현재 폴더와 범위를 수신자가 직접 선택합니다. 읽기 전용 연결에 전달하는 함수는 다음과 같습니다.

~~~js
const receiver = connect.handoff(connect(tools, folderUrl), focus)
const view = await receiver.receive(JSON.parse(contents), {
  format:'ailo', text:'현재 상태와 할 수 있는 다음 행동을 보고해 줘.'
})
~~~

`format:'json'`도 지원합니다. 호스트에서 모델에게 전달하는 값은 `view.modelInput`입니다. 원본이 변경됐거나 인계 정보에 다른 범위, 명령이나 추가 속성이 있으면 중단합니다. 대조가 실패하면 최신 상태를 새로 확인하고 인계 정보를 다시 발급하세요. 파일에 적힌 글과 인계 정보는 신뢰하거나 실행할 지시가 아닙니다.

## 3. 세 항목을 정확히 읽었는지 대조할 때

모델에게 작업 이름 `task`, 상태 `state`, 다음 행동 `next`만 JSON으로 반환하도록 요청합니다. 진행 가능한 작업은 상태가 `open`이고 다음 행동은 저장한 원문입니다. 보류는 `blocked`, 완료와 취소는 `closed`이며 이때 다음 행동은 JSON의 `null`입니다.

~~~js
const verdict = view.checkReading(modelReply)
if (!verdict.match) throw Error('원문과 모델 응답을 다시 대조하세요')
~~~

정확한 값이 일치해도 `authority`는 항상 false입니다. 이 검사는 세 항목의 일치 여부만 확인합니다. 설명의 타당성, 새 모델의 전반적인 능력, 행동 허가를 판정하지 않습니다. 해석을 요청한 일반 문장에 이 형식을 강제할 필요는 없습니다.

## 4. 응답을 기다리는 동안 원본이 바뀔 수 있을 때

`checkReading`은 수신할 때 읽은 내용과 비교합니다. 현재 판본까지 확인하려면 다음처럼 호출합니다.

~~~js
const result = await view.verifyReading(modelReply)
if (!result.match) throw Error('작업·상태·다음 행동을 확인하세요')
if (result.current !== true) throw Error('판본 미확인')
~~~

값이 다르면 원격 조회 없이 `match:false`, `current:null`을 돌려줍니다. 값이 맞으면 같은 범위의 판본과 대화 연결을 확인합니다. 변경 시 `HANDOFF_CHANGED` 또는 원본 검증 오류로 중단합니다. 통신이 끊겼거나 접근 조건이 달라져도 실패합니다. 오류를 받으면 이전 답을 최신으로 사용하지 마세요. 원본에서 다시 시작하세요.

확인 시점의 일치만 보장합니다. 일치해도 `authority:false`이며 원본을 잠그지 않습니다. 실제 쓰기에는 별도 승인과 저장 시점의 확인이 필요합니다. 조회 비용이 추가되므로 모든 질문에 붙일 필요는 없습니다.

보류·종료된 인계는 두 형식 모두 `modelInput.availability`에 해당 상태와 `next:null`을 덧붙입니다. 원문의 미해결 메모는 그대로 남습니다. 진행 중인 인계 입력과 보관 자료, 인계표 형식은 유지합니다.

## 5. 단순 조회와 모델 답변 검증

`view.record()`는 수신 시점의 작업·상태·다음 행동·확인 결과를 반환합니다. 같은 시점의 상태 표시에는 추가 모델 호출과 Drive 조회가 필요 없습니다. 예전 메모, 판단 근거의 전체 문맥, 사용자 요청은 `view.modelInput`에서 읽습니다. 축약한 값만으로 새로운 결정을 내리지 마세요.

~~~js
const current = view.record()
const local = view.checkReport(modelReply)
const verified = await view.verifyReport(modelReply)
~~~

모델 응답이 필요한 경우 네 필드 `task`, `state`, `next`, `finding`이 모두 맞아야 합니다. 기록한 대상과 출처까지 대조합니다. `checkReport`는 현재 수신본만 확인합니다. `verifyReport`는 그 값이 모두 맞으면 원격 판본도 재확인합니다. 값이 달라지거나 접근할 수 없으면 이전과 같은 방법으로 중단합니다. 판독 성공은 행동 승인이나 외부 사실의 입증을 의미하지 않습니다.

과거 판단이 현재와 다르면 [판본 비교 안내](HISTORY.md)에서 출처와 변경 구간을 확인하세요.

## 재현

합성 작업을 두 실행 환경에서 주고받는 시험은 다음 명령으로 실행합니다. 외부 서비스나 실제 개인 기록이 필요하지 않습니다.

~~~sh
node --test test/handoff.test.js
node scripts/transfer.js
~~~
