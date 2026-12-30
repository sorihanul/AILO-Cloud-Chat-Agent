# 실행 파일 선택과 큰 폴더 관리

[처음 사용하기](START_HERE.md)의 예시는 **휴대용판**으로 진행합니다. 평소처럼 기록을 열고 저장할 때는 파일을 바꾸거나 폴더를 새로 구성할 필요가 없습니다.

| 사용 목적 | 실행 파일 | 지원 배치 |
|---|---|---|
| 첫 연결, 대화에서 작업 열기와 저장, 백업과 이전 | [휴대용판](cloud-agent-portable.js) | flat · partitioned · tree |
| 대화와 지정 작업을 읽기 전용으로 열기 | [읽기 전용판](cloud-agent-reader.js) | flat · partitioned · tree |
| 이력 점검, 영수증과 복구 카드 관리 | [복구판](cloud-agent-recovery.js) | flat · partitioned · tree |
| 프로그램에서 지정한 작업을 직접 읽고 쓰기 | [기본판](cloud-agent.js) | flat · partitioned |
| 경험 추천과 검수 항목 선택 | [확장판](cloud-agent-extended.js) | flat · partitioned |

각 파일은 독립적으로 실행합니다. 같은 폴더를 다룰 때는 프로그램 버전을 맞추세요. 예를 들어 [대화 연결 예제](BOOT.md)의 `start`는 휴대용판, 읽기 전용판, 복구판에서 제공합니다. 기본판과 확장판은 연결 방법이 다릅니다.

## 폴더가 커졌을 때

새 대화에서 첫 기록을 열 때 읽어야 할 목록이 너무 크면 [저장 구조 비교](LAYOUTS.md)로 `tree`가 유리한지 살펴보세요. 작은 폴더는 기본 설정을 유지하는 편이 간단합니다. 사용 중인 폴더를 초기화하지 마세요.

## 같은 대화를 이어서 읽기

첫 질문에서 작업·프로젝트·대화의 독립적인 폴더를 한 번에 최대 세 곳씩 조회합니다. 각 폴더의 여러 페이지는 앞 페이지가 끝나야 이어서 읽습니다. 병렬 처리가 제한된 호스트에서는 시간 절감이 작을 수 있습니다.

같은 연결에서 다음 질문을 할 때는 `start`가 돌려준 `ask`를 그대로 사용하세요. 직전 대화의 위치는 그 연결의 읽기 전용 캐시에서만 사용합니다. 파일의 최신 부모·권한·이름·지문을 확인하고, 최종적으로 루트부터 연결된 모든 경로와 판본을 다시 확인합니다. 이미 이동한 기록이나 지문 없는 기록은 정상 탐색으로 돌아갑니다. 접근 실패나 충돌이 있으면 결과를 확정하지 않습니다.

새 연결에는 이 위치를 보내지 않습니다. `clearRecords()`로 해당 캐시를 비우거나 `start`의 다섯 번째 인수에 `{reuseRecords:false}`를 넣어 재사용을 끌 수 있습니다. 캐시를 지워도 Drive 기록은 남습니다. 대화와 프로젝트 또는 작업의 이력 폴더가 중복되면 해당 경로의 복귀를 중단하고 [이력 점검](SURVIVAL.md)을 먼저 하세요.

## 처음부터 대규모로 시작하기

호스트가 [연결과 권한](BOOT.md)을 확인하고 사용자가 빈 비공개 폴더와 쓰기를 승인한 뒤에만 실행합니다. 아래 예시는 비동기 함수 안에서 사용합니다.

~~~js
const connect = require('./cloud-agent-portable.js')
const write = connect(tools, emptyFolderId, {write:true})
const agent = await write({op:'init', layout:'tree', allowWrite:true,
  data:{name:'모래', role:'문헌 검토'}})
const project = await write({op:'create', project:'문헌', guard:agent.guard,
  data:{goal:'원문 대조'}, allowWrite:true})
const task = await write({op:'create', project:'문헌', task:'표확인',
  guard:project.guard, data:{goal:'수치 검토', status:'active', next:'표 1 확인'}, allowWrite:true})
await write({op:'pin', project:'문헌', task:'표확인', thread:'검토A',
  guard:task.guard, data:{note:'첫 대조'}, allowWrite:true})
~~~

폴더가 비었다는 판정을 받지 못하면 쓰기를 멈추고 이전 작업 상태부터 확인합니다. `layout`을 생략하면 일반 연결에서 기존 기본값인 `partitioned`를 사용합니다.

## 다음 대화에서 열기

~~~js
const reader = require('./cloud-agent-reader.js')
const session = await reader.start(tools, folderId,
  {project:'문헌', thread:'검토A'}, '어디까지 했지?', {discover:false})
if (session.state !== 'ready') return session
const first = session.turn.modelInput
const ask = async question => (await session.ask(question)).modelInput
~~~

`discover:false`는 이전 배치의 위치를 찾는 선택적 검색만 생략합니다. 필요한 폴더 목록은 전 페이지를 확인합니다. 모델에는 해당 질문에 대한 modelInput만 전달합니다. 읽기 전용판에서 이름을 아는 작업이나 대화를 열 수 있고, 개체와 프로젝트 이름 목록도 확인할 수 있습니다. 프로젝트 안의 작업 탐색이나 변경 제안, 승인 후 저장에는 휴대용판을 선택합니다.

## 기존 기억을 보존하며 이전하기

먼저 기존 기록을 읽기 전용으로 점검합니다. 원본에 대한 쓰기를 잠시 중단하고 [보관 지문과 복구 카드](SURVIVAL.md)를 원본과 분리해 보관하세요. 승인받은 **새 비공개 빈 폴더**로 복원할 때만 배치를 선택합니다.

~~~js
const connect = require('./cloud-agent-recovery.js')
const source = connect.rescue(tools, trustedCard)
const checked = await source.inspect()
// 지문과 새 목적지를 확인하고 복원 승인을 받은 뒤 실행
const request = {destination:newId, confirmFolder:newId, approved:true, targetLayout:'tree'}
const restored = await source.restore(request)
const history = await connect.protect(tools, newId).check('history')
~~~

1. `restored.confirmed`와 판본 수, 색인 경고, 전체 이력의 문제와 경고를 확인합니다. 사용 중이던 대화와 근거, 이전 판본도 새 연결에서 대조합니다.
2. 중단되면 새 위치의 상태를 먼저 확인합니다. 확인된 동일 요청은 `source.restore({...request, resume:true})`로 재개합니다. 불완전한 생성이나 두 후속판이 있으면 [복구 절차](RECOVERY.md)를 먼저 확인합니다.
3. 이전이 확인된 후에만 호스트에서 작업 위치를 바꿉니다. 새 위치의 지문은 달라집니다. 기존 확인값을 사용하지 마세요. 새 영수증과 백업도 별도로 발행합니다.
4. 이전 직후에는 원래 위치를 다시 선택할 수 있습니다. 이전 후에 변경한 기록까지 되가져오려면 새 위치에서 다시 백업하고 또 다른 빈 폴더에 `targetLayout:'partitioned'`로 복원합니다. 기존 폴더에 덮어쓰지 않습니다.

[오프라인 보관본](PORTABLE.md)이 있다면 같은 방식으로 `restoreBackup` 요청에 `targetLayout:'tree'`를 추가할 수 있습니다. 폴더가 이미 있으면 설치 파일을 교체해도 물리적 배치는 그대로입니다.

## 조회 범위와 비용

프로젝트·작업·대화 이름으로 읽어야 할 하위 폴더를 결정합니다. 같은 경로에 여러 이름이 모이면 해당 폴더의 마지막 페이지까지 읽고 정확한 파일을 구별합니다. 경로만으로 최신판을 확정하지 않습니다. 대화가 가리킨 작업을 확인할 때 개체·프로젝트·작업·대화의 판본과 파일 위치를 대조합니다. 관련 경로가 중복되거나 조회가 덜 끝났으면 거부합니다. 다른 경로까지 검사하려면 복구판의 `check('history')`를 사용합니다.

작업용 마지막 폴더는 최대 8,192개, 프로젝트와 대화는 각각 최대 64개와 256개입니다. 필요한 경로만 생성합니다. 계층이 깊어 첫 대화에서 호출 횟수가 늘며 생성·복원·전수 검사도 비싸질 수 있습니다. 실제 비용은 이름 분포, 폴더 수, 페이지 크기와 커넥터에 달려 있습니다. [10만 작업 모의 시험과 사용 조건](TESTS.md)을 확인하세요.
