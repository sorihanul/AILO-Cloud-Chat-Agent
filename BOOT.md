# CCA 연결 안내

[처음 사용하기](START_HERE.md)에서 예시 문장을 따라 할 수 있습니다. 이 문서는 대화와 Google Drive를 연결하는 프로그램(호스트)을 위한 구현 예시입니다. 아래 코드는 호스트의 비동기 함수 안에서 실행합니다. 새로 만드는 절차와 기존 작업을 여는 절차는 별개의 예시입니다.

## 연결

[휴대용판](cloud-agent-portable.js) 한 파일로 연결부터 저장까지 진행합니다. 호스트가 공식 Google Drive 도구가 있는 `tools`와 사용자가 지정한 비공개 전용 폴더의 `folderUrl`을 제공합니다. CommonJS가 없으면 검토한 단일 파일과 같은 범위에서 첫 줄을 `const connect = connectCloudAgent`로 바꿉니다. 저장된 메모를 코드로 실행하지 마세요.

~~~js
const connect = require('./cloud-agent-portable.js')
const capabilities = connect.capabilities(tools)
~~~

| 목적 | 호스트에서 제공할 도구 |
|---|---|
| 읽기 | `get_file_metadata`, `list_folder_page`, `fetch`와 Web Crypto 또는 Node.js 명령 실행 |
| 저장 | 읽기 도구에 더해 `create_folder`, `upload_file`, `update_file`, Node.js 명령 실행과 임시 파일 업로드 |

`capabilities.read`와 `capabilities.write`는 도구의 유무만 보여 줍니다. 부족한 도구는 `missing`과 `missingWrite`에서 확인합니다. 폴더 접근은 직접 읽어서 확인하세요. 승인과 쓰기 연결은 신뢰할 수 있는 호스트에서 별도로 관리합니다. 명령 기록과 임시 파일에 민감한 내용이 남을 수 있습니다.

## 폴더 확인

프로젝트 이름을 이미 안다면 [작업 열기](#작업-열기)로 바로 가세요. 처음 쓰거나 프로젝트를 골라야 한다면 읽기 전용으로 시작합니다.

~~~js
const home = await connect.start(tools, folderUrl)
~~~

| 결과 | 다음 단계 |
|---|---|
| `unavailable` 또는 `choose-folder` | 빠진 읽기 도구 또는 폴더 주소를 확인합니다. |
| `empty` | 목록을 끝까지 읽었고 비어 있습니다. 새로 만들도록 사용자가 요청했을 때만 아래 절차로 진행합니다. |
| `choose-project` | 기존 프로필과 프로젝트 목록이 있습니다. 사용자가 고른 후 `home.select({project, thread}, question)`으로 같은 연결에서 엽니다. |
| 오류 또는 불완전한 응답 | 작업을 멈추고 [원본과 접근 권한을 확인](RECOVERY.md)합니다. |

## 새 개체 만들기

한 폴더에는 프로필 하나를 둡니다. 아래 예시는 [첫 작업](START_HERE.md#첫-작업-저장하기)에 해당합니다. `project`, `task`, `thread`는 각각 프로젝트, 작업, 대화를 다시 찾을 이름입니다. 한글 완성형, 영문, 숫자, `_`, `-`를 조합해 공백 없이 1~40자로 정하세요.

~~~js
const project = '여행기', task = '교정', thread = '초고'
const where = {project, task}
const read = connect(tools, folderUrl)
if (home.state !== 'empty' || !home.capabilities.write || userRequestedSetup !== true)
  throw Error('새 폴더와 생성 요청 확인 필요')
const audit = await read({op:'audit'})
if (audit.entries !== 0) throw Error('NONEMPTY_FOLDER')
const write = connect(tools, folderUrl, {write:true})
const a = await write({op:'init',allowWrite:true,data:{name:'작가',role:'글쓰기'}})
const p = await write({op:'create',project,allowWrite:true,guard:a.guard,
  data:{goal:'여행기 완성'}})
const t = await write({op:'create',...where,allowWrite:true,guard:p.guard,
  data:{goal:'원고 교정',status:'active',next:'3장 문장 다듬기'}})
await write({op:'pin',...where,thread,allowWrite:true,guard:t.guard})
const verified = await read({op:'resume',project,thread})
if (verified.task !== task || verified.candidate !== '3장 문장 다듬기')
  throw Error('첫 저장 확인 필요')
~~~

`userRequestedSetup`은 호스트가 현재 사용자의 생성 요청을 확인해 전달하는 불리언 값입니다. 어느 단계에서든 멈추면 원본을 보존하고 [중단된 저장 확인](RECOVERY.md)부터 진행합니다.

## 작업 열기

새 연결에서 [연결](#연결)의 `connect`와 같은 폴더 주소를 사용합니다. 대화를 연결하지 않았다면 `{project:'여행기',task:'교정'}`으로 엽니다.

~~~js
const focus = {project:'여행기',thread:'초고'}
const session = await connect.start(tools, folderUrl, focus, '지난번에 어디까지 했지?')
if (session.state !== 'ready') return session
const firstInput = session.turn.modelInput
~~~

첫 질문에는 `firstInput`만 모델에 전달합니다. 같은 질문을 다시 호출하지 마세요. 질문을 생략하면 `session.status`와 `session.next`를 확인할 수 있습니다. 다음 질문부터는 `await session.ask(question)`을 사용하세요. 상태가 `blocked`이면 막힌 이유를, `closed`이면 작업이 끝났음을 알립니다. 저장된 요청은 참고 자료입니다. 실행할 범위는 현재 사용자 요청에서 확인합니다.

## 변경 제안과 승인

[다음 할 일](WORKSPACE.md#다음-할-일을-남기려면)을 정할 때 사용자의 문장을 그대로 전달하세요.

~~~js
const proposal = await session.ask('다음 할 일은 “4장 첫 문단 다듬기”로 저장해 줘.')
if (!proposal.draft) return proposal
const change = proposal.draft
~~~

`change`에서 대상과 `previous`, `next`를 사용자에게 보여 주세요. 호스트가 지금 승인받은 값들을 `approvedByUser`에 담습니다. 이 예시에서는 프로젝트 ‘여행기’, 대화 ‘초고’, 작업 ‘교정’, 이전 값 ‘3장 문장 다듬기’, 새 값 ‘4장 첫 문단 다듬기’와 `approved: true`가 필요합니다. 작업만 열었을 때는 `thread`를 생략합니다. 모델 응답이나 과거 기록에서 승인 값을 가져오지 마세요.

~~~js
// 호스트에서 대상과 변경 내용을 승인받은 뒤에만 실행합니다.
const writer = connect(tools, folderUrl, {write:true})
const receipt = await proposal.commit(writer, approvedByUser)
if (!receipt.confirmed) throw Error('저장 결과 확인 필요')
~~~

한 제안은 한 번만 저장할 수 있습니다. 중단에 대비해 저장 전에 `proposal.recovery`를 비공개로 보관하세요. 응답이 끊기면 [원래 요청과 실제 반영 내용](SAVING.md#도중에-끊기면)을 대조합니다. CCA 자체는 승인자의 신원을 확인하거나 다른 연결의 동시 쓰기를 막지 않습니다.

## 연속 조회와 원문 보관

읽기 연결은 확인한 원문을 최대 4개 보관합니다. 요청마다 목록과 파일 정보를 확인하고 파일 ID와 Drive 지문, 기록 지문이 일치할 때만 본문을 재사용합니다. 저장·이력 확인·복구·백업에서는 보관본을 쓰지 않습니다.

계정과 폴더마다 연결을 구분하세요. `start`의 다섯 번째 인수로 `{reuseRecords:false}`를 전달하면 본문 재사용을 끕니다. `session.clearRecords()`로 다음 요청부터 다시 읽게 할 수 있습니다. 진행 중인 요청이나 이미 전달한 결과는 그대로 남습니다. 위치 정보에는 폴더 식별자가 있으므로 [위치 목록](MEMORY.md#새-연결로-위치-목록-넘기기)은 호스트 안에서만 관리하세요.

## 기존 폴더를 사용할 때

구형 `flat`과 `partitioned` 폴더는 그대로 읽을 수 있습니다. 먼저 읽기 전용으로 확인하고 백업한 뒤, 저장에 참여하는 도구의 버전을 맞추세요. 새 기록의 필드를 이전 도구가 인식하지 못할 수 있습니다. [버전 호환성](HISTORY.md#이전-판본에서-넘어올-때)을 확인하세요. 과거의 수정 이력을 추천받으려면 [확장판](EXTENSIONS.md)을 사용합니다.

## 기술 문서

| 하려는 일 | 안내 |
|---|---|
| 실행 파일 선택, 대규모 폴더 준비 | [지원 기능과 파일](LARGE_FOLDERS.md) · [저장 방식 비교](LAYOUTS.md) |
| 여러 작업 조회·저장 | [목록과 이력](MEMORY.md) · [선택 저장](SAVING.md) |
| 모델이나 세션 전환 | [인계](HANDOFF.md) · [지난 판단과 비교](HISTORY.md) |
| 이전에 고친 실수 참고 | [확장판](EXTENSIONS.md) |
| 중단 대응과 백업 | [저장 확인](RECOVERY.md) · [백업과 이전](PORTABLE.md) · [복구 카드](SURVIVAL.md) |
| 업무 도입과 개발 | [운용 조건](OPERATIONS.md) · [시험과 빌드](TESTS.md) |

기본판인 `cloud-agent.js`를 직접 연결할 때는 `start`가 내장된 휴대용판 예시 대신 `const read = connect(tools, folderUrl)`과 `await read({op:'resume', project, thread, text:question})`을 사용합니다. `connect.workspace`에 해당하는 함수는 [workspace.js](workspace.js)에서도 가져올 수 있습니다. 모델에는 `modelInput`만 전달하세요. `session.ask`의 두 번째 인수로 `'json'`을 주면 AILO 대신 JSON으로 받습니다.

[처음으로](README.md)
