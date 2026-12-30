# 하던 일 묻기와 다음 행동 변경하기

개체와 작업을 처음 만드는 방법은 [시작 안내](BOOT.md)에 있습니다. 이 도구는 이미 선택한 한 작업 또는 대화에 붙여 씁니다. 입력이 무엇이든 먼저 원본을 읽습니다. 모델과 대화하는 기능은 호스트에서 제공합니다.

## 이렇게 말해 보세요

| 사용자 요청 | 결과 |
|---|---|
| 지난번에 어디까지 했지? | 현재 작업 상태와 대화 기록을 모델에게 전달할 자료로 준비합니다. |
| 다음 할 일은 “표 2의 표본 수 확인”으로 저장해 줘. | 진행 중인 작업이면 현재 값과 새 값을 나란히 담은 제안을 만듭니다. |
| 다음 행동을 "출처 대조"로 기록해 | 같은 형식의 변경 제안을 만듭니다. |
| Set next step to "Check table 2". | 영어로도 제안을 만듭니다. |
| 다음 할 일을 바꿔도 돼? | 확인 질문으로 전달합니다. 변경 제안을 만들지 않습니다. |

자동 제안은 다음 할 일·작업·행동이 명시된 짧은 한 문장만 지원합니다. 모호한 문장, 부정문, 항목이 여러 개인 문장과 따옴표 없는 요청은 일반 대화로 남습니다. 보류·완료·취소된 작업은 변경하지 않습니다. 작업명·대화명·폴더와 이력은 이 경로로 바꿀 수 없습니다.

## 연결하기

이미 검토한 단일 파일에서 `connectCloudAgent`를 쓸 수 있습니다. 아래 CommonJS 예시는 호스트의 비동기 함수 안에서 실행합니다. 기본 실행 파일과 별도 `workspace.js` 모듈을 사용한다면 `connect.workspace` 대신 `require('./workspace.js')`를 호출합니다.

~~~js
const connect = require('./cloud-agent-portable.js')
const read = connect(tools, folderUrl)
const ask = connect.workspace(read, {project:'문헌', thread:'검토A'})
const current = await ask('지난번에 어디까지 했지?')
const proposal = await ask('다음 할 일은 “표 2의 표본 수 확인”으로 저장해 줘.')
~~~

대화가 없으면 `{project:'문헌',task:'표확인'}`을 사용합니다. 기존 대화와 함께 이어야 하는 작업은 대화 이름을 사용해야 연결도 같이 갱신됩니다. 모델에는 `current.modelInput`만 전달합니다. 두 번째 인수를 `'json'`으로 주면 AILO 대신 JSON으로 반환합니다.

## 승인받은 변경 반영하기

`proposal.draft`가 있는 경우에만 사용자에게 대상과 변경 전후의 값을 제시하세요. 호스트가 현재 요청에서 승인한 대상과 값을 확인해 아래처럼 전달합니다. 예시의 `approvedByUser`는 호스트가 직접 만든 객체이며 모델 응답이나 기록에서 가져오지 않습니다. 판본 확인값은 쓰기 승인과 구별합니다.

~~~js
// 승인 객체 예시
// {project:'문헌',thread:'검토A',task:'표확인',previous:'표 1 확인',
//  next:'표 2의 표본 수 확인',approved:true}
const write = connect(tools, folderUrl, {write:true})
const receipt = await proposal.commit(write, approvedByUser)
if (!receipt.confirmed) throw Error('저장 결과 확인 필요')
~~~

기록하기 전에 `proposal.recovery`를 비공개로 보관하면 중단 후 기존 [복구 순서](SAVING.md)를 적용할 수 있습니다. 이 객체에는 이름, 판본 확인값과 제안이 포함됩니다. 저장 호출은 한 제안에 한 번만 시도합니다. 응답이 끊겼거나 마지막 확인 읽기에 실패했다면 새 제안을 만들기 전에 원본을 먼저 읽으세요. 이미 반영된 변경은 반복하지 않습니다.

`approved:true`는 호스트가 명시하는 의사 표시입니다. CCA가 승인자의 신원을 확인하지는 않습니다. 읽기 연결만 모델 쪽에 제공하고 쓰기 연결과 승인 절차는 신뢰할 수 있는 호스트에서 별도로 관리하세요.
