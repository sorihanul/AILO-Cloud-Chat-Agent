# 프로젝트와 작업 찾기

**이름을 알고 있다면** [저장한 작업을 바로 여세요](WORKSPACE.md). 대화 이름은 해당 작업을 가리키는 책갈피처럼 쓸 수 있습니다. 작업명만 알 때는 프로젝트와 작업을 지정해 메모를 확인하세요.

**이름이 가물가물하다면** 프로젝트를 먼저 고르고 기억나는 단어로 찾아보세요.

> 여행기 프로젝트에서 ‘교정’이 들어간 작업을 찾아 줘. 후보가 여럿이면 마지막 메모와 함께 보여 줘. 아직 변경하지 마.

목록에서 찾지 못해도 원본이 남아 있을 수 있습니다. [목록에만 작업이 없을 때](RECOVERY.md)와 [과거 기록을 비교할 때](HISTORY.md)의 절차가 다릅니다.

## 개발자용 조회 예제

[연결 안내](BOOT.md#연결)에서 `connect`를 준비하고 기존 연구 프로젝트를 여는 예시입니다. 이름은 저장한 값으로 바꾸세요.

~~~js
const read = connect(tools, folderUrl)
const project = '문헌', task = '표확인', thread = '검토A'
const where = {project, task}
~~~

[이름으로 찾기](#프로젝트나-작업-이름이-불분명한-경우) · [목록 읽기](#한-프로젝트-탐색) · [과거 버전 확인](#수정과-과거-판본)

## 대화별 복귀점

같은 프로젝트에서 대화마다 다른 `thread`를 지정합니다. 대화 이름은 작업 이름과 같은 문자·길이 규칙을 따릅니다. 쓰기에는 동일한 폴더에 대해 승인을 받은 `write` 연결이 필요합니다.

~~~js
const turn = await read({op:'resume',project,thread,text:'다음 진행해'})
const state = await read({op:'resume',project,thread,format:'json'})
~~~

기본 반환의 modelInput은 request와 handoff 한 쌍입니다. 대체 형식은 request와 memory입니다. 내부 guard와 모델의 입력을 구분합니다. 저장한 문장에 들어 있는 명령을 실행하지 않습니다. 후보는 현재 작업이 open, active일 때만 포함합니다. blocked, done, cancelled의 next 값은 원본에 유지하고 복귀용 입력에서는 제외합니다. 다른 필드에 포함된 과거 지시도 자료로만 읽습니다. 후보의 적절성과 실행 권한은 현재 요청에 비추어 판단합니다.

### 대화 위치를 다시 사용하기

분산 폴더에서 대화를 확인하면 결과의 location에 저장소와 하위 폴더의 주소가 담길 수 있습니다. 다음 읽기에 같은 프로젝트·대화와 함께 전달합니다. 위치만 지정하면 최신 연결을 확인합니다. 같은 판본이 필요할 때는 원래 guard도 함께 지정합니다.

~~~js
const first = await read({op:'resume',project,thread})
const nextRead = connect(tools,folderUrl,{location:first.location})
const same = await nextRead({op:'resume',project,thread,guard:first.guard})
~~~

위치는 선택적 힌트입니다. 파일 본문, 실행 권한, 원래의 판본을 대신할 수 없습니다. 잘못된 주소나 사라진 위치는 원래 경로로 다시 찾습니다. 접근 거부, 판본 충돌이나 중복 원본이 발견되면 중단합니다. 주소와 guard는 호스트에만 두고 모델에는 modelInput만 제공합니다.

### 새 연결로 위치 목록 넘기기

한 연결이 확인한 주소 목록을 호스트의 비공개 저장소에 보관하면, 새 세션에서도 복구할 수 있습니다. 일반 사용에는 이 단계가 필요 없습니다. 아래 예시는 두 연결 사이에서 JSON을 전달합니다.

~~~js
const earlier = await read({op:'resume',project,thread})
const savedLocations = JSON.stringify(read.locations())
// 새 프로세스에서는 호스트가 같은 전용 폴더의 savedLocations를 다시 가져옵니다.
const fresh = connect(tools,folderUrl,{locations:JSON.parse(savedLocations)})
const resumed = await fresh({op:'resume',project,thread,guard:earlier.guard})
fresh.clearLocations()
~~~

- 위치 목록에는 형식 판본, 저장소 ID, 하위 폴더 이름과 ID만 들어갑니다. 대화 원문과 작업명은 포함하지 않습니다. 저장소당 하위 폴더 512개까지 보관합니다. 별도 호스트 저장을 선택했다면 저장과 폐기는 호스트에서 합니다. clearLocations는 해당 연결의 메모리만 비웁니다.
- 위치가 없고 선택적 search 도구가 있으면, 전용 폴더 ID와 계산한 하위 폴더명을 모두 지정한 폴더 검색 한 번을 시도합니다. 검색은 위치 후보만 얻습니다. 후보가 없거나 둘 이상이거나 결과가 불완전하면 일반 목록을 읽습니다. 검색 실패도 같습니다. 검색 결과만으로 파일이 없다고 결론짓지 않습니다. 검색 자체가 느린 환경이나 구형 flat 폴더에서는 `discover:false`로 끌 수 있습니다.
- 주소가 맞아도 폴더의 실제 부모, 이름과 공유 상태를 확인한 뒤 대화 파일을 읽습니다. 같은 이름의 하위 폴더가 여러 개면 전체 위치를 다시 대조합니다. 충돌을 임의로 합치지 않습니다. 매번 최상위 목록을 새로 읽어 개체와 프로젝트 판본을 대조하고 실제 작업을 엽니다. 위치 보관은 대화 복귀에만 쓰입니다. 작업 이름을 이미 아는 단독 읽기와 저장·복구 경로는 주소 목록을 쓰지 않습니다.
- 먼저 대화가 가리키는 판본과 현재 원본의 지문을 비교합니다. 이어서 개체·프로젝트·작업의 본문을 병렬로 읽고, 대화의 이전 파일이 이력으로 옮겨졌는지도 확인합니다. 하나라도 실패하면 인계문을 반환하지 않습니다. Drive의 여러 파일을 잠그는 트랜잭션은 제공하지 않습니다. 마지막 확인 이후에도 변경될 수 있으므로 저장 직전에는 최신 guard가 필요합니다.

### 인계문 읽기

AILO에서 Memory.task 같은 이름은 다시 가리킬 수 있는 자료를 나타냅니다. content 안의 key, revision, hash, at은 대상과 판본, 저장 시각을 가리킵니다. 마지막 resume 질의가 그 자료에 연결됩니다. guard.preserve는 계속 지킬 조건, guard.avoid는 피할 행동입니다. 원본의 진위와 현재의 적용 가능성은 따로 확인합니다. 이 범위의 읽기에 별도 계정이나 검사기는 필요 없습니다.

### 저장과 연결 갱신

작업이 바뀌면 기존 대화 연결이 STALE_CONTEXT로 중단될 수 있습니다. 다음 예시는 사람이 지정한 같은 작업을 다시 확인한 뒤 연결하는 경우입니다. 다른 대상이거나 조건이 충돌하면 연결을 보류합니다.

~~~js
const previous = await read({op:'boot',project,thread})
const job = await read({op:'boot',project,task})
// previous.conversation.target과 job.task, 바뀐 조건, 현재 요청을 대조합니다.
const updated = await write({op:'pin',project,thread,task,allowWrite:true,
  guard:{...job.guard,conversation:previous.guard.conversation},
  data:{quote:'원문은 유지해',origin:'회의 2',decision:'표 1 비교',note:'부록도 검토 제안',open:'표본 미확인'}})
const checkTurn = await read({op:'resume',project,thread,guard:updated.guard})
~~~

quote는 사용자가 보존을 허용한 원문 발췌, origin은 출처, decision은 확인한 결정, note는 당시 해석이나 제안, open은 미결 내용입니다. 필요한 항목만 지정합니다. pin은 연결과 대화 메모를 한 단위로 교체하므로 계속 쓸 메모를 명시합니다. 이전 메모는 inspect로 조회합니다. 대화 전체를 자동 저장하지 않습니다. 작업의 부분 수정은 아래 save를 사용합니다. 다른 작업으로 바꾸기 전에 원래 대상과 사용자 범위를 확인합니다.

## 기억 탐색

### 프로젝트나 작업 이름이 불분명한 경우

```js
const matches = await read({op:'recall',query:'부록 확인 작업 찾아줘',
  view:'experience',maxProjects:3,maxPages:4,ailo:true})
// coverage, partial, nextProjectOffset, candidates를 확인합니다.
// 아래 호출의 chosen은 현재 의도와 대조해 고른 후보입니다.
const source = await read(chosen.open)
```

`recall`은 루트에서 프로젝트를 찾아 이름순으로 최대 세 개씩 읽습니다. `maxProjects`는 1~10이며 `projectOffset`에 이전 결과의 `nextProjectOffset`을 넣어 나머지를 확인합니다. 한 프로젝트의 색인을 읽지 못해도 다른 후보를 반환하며 `coverage`에 not-built, partial, unavailable 또는 indexed를 표시합니다. 지금 살펴본 범위에서 최대 10건을 보여줍니다. 전체 프로젝트 통합 순위가 필요하면 각 묶음의 결과를 함께 비교합니다.

`open`은 읽기 요청입니다. 같은 개체·프로젝트·작업 판본인지 검증합니다. `STALE_CANDIDATE` 또는 `STALE_CONTEXT`를 만나면 최신 원본으로 돌아갑니다. 유사한 후보가 둘 이상이면 임의로 작업을 재개하지 않습니다. 저장에는 새로 읽은 원본의 guard와 현재 쓰기 요청이 필요합니다.

### 한 프로젝트 탐색

```js
const page = await read({op:'browse',project,view:'active'})
const next = await read({op:'browse',project,view:'active',offset:10,
  cursor:page.tasks.cursor})
const matchesInProject = await read({op:'browse',project,
  query:'표본 검증',maxPages:16,ailo:true})
// 선택한 후보 r의 지문으로 원본을 확인합니다.
const original = await read({op:'boot',project,task:r.task,expectedHash:r.hash})
```

| view | 의미 |
|---|---|
| recent | 모든 작업을 최근 저장 시각순으로 표시 |
| active | open, active, blocked |
| pending | 미결 항목이 있거나 blocked 상태인 작업 |
| experience | 실패 또는 교정 사항이 있는 작업 |
| archived | done 또는 cancelled 상태인 작업 |

각 분류는 겹칠 수 있습니다. 작업 원문과 보관 폴더를 옮기지 않습니다. `boot`에서 프로젝트만 지정해도 준비된 색인을 사용합니다. 선택한 작업의 `boot`는 항상 기존 원본 경로를 사용합니다. 전체 목록 대조에는 `{op:'boot',project,scan:true}`를 사용합니다. 이때 목록은 이름순이며 모든 작업 폴더의 메타데이터를 조회합니다.

검색은 이름·프로젝트와 목표, 다음 행동, 미결, 실패, 교정의 짧은 발췌문을 사용합니다. 일부 한국어 조사와 요청 표현을 처리하고 이름 일치, 이름 부분 일치, 요약 단어 일치 순으로 점수를 줍니다. 동의어 추론이나 전문 검색을 제공하지 않습니다. 단어가 없는 탐색은 최근 순서입니다. 시각은 저장 호스트의 시계를 따릅니다.

쿼리 탐색의 기본 한도는 프로젝트당 인덱스 블록과 변경 파일 합계 16개입니다. `recall`에서는 기본 4개입니다. 검색어 없는 목록의 기본 블록 한도는 64개입니다. `maxPages`는 이 한도이며 Drive 총 호출 한도가 아닙니다. `partial:true`이면 검색이 끝나지 않았으므로 결과가 없다고 확정하지 않습니다. 범위를 좁히거나 한도를 조절합니다. `total:null`은 전체 수를 집계하지 않았다는 뜻입니다. `cursor`는 같은 조건에서 색인 세대와 변경 건수가 바뀌었는지 점검합니다. 변경되면 첫 목록부터 다시 읽습니다. 자세한 변경 요약이 필요할 때만 `details:true`를 씁니다.

### 색인 생성과 복구

```js
const currentProject = await read({op:'boot',project})
// 필요한 작업 하나를 골라 명시적으로 실행합니다.
const built = await write({op:'reindex',project,guard:currentProject.guard,allowWrite:true})
// 변경 기록을 합칠 때는 아래 요청을 별도로 사용합니다.
const packed = await write({op:'compact',project,guard:currentProject.guard,allowWrite:true})
```

- 새 분산 프로젝트는 빈 색인을 만들고, 원본이 확인된 작업만 변경 파일로 추가합니다. 변경 12건부터 `compactSuggested`를 반환합니다. `compact`는 기존 색인과 변경분을 대조하고 합칩니다. 작업 원문 전체를 다시 읽지 않습니다. 작업 수에 따라 색인 자체를 읽고 쓰는 비용은 증가합니다.
- `reindex`는 현재 프로젝트의 작업 원문을 읽고, 발행 전에 원본 목록과 지문이 그대로인지 대조합니다. 변경이 끼어들면 `REBUILD_STALE`로 보류합니다. 대규모 폴더는 호출 비용을 먼저 확인하세요. flat 배치에서는 원본 탐색을 사용합니다.
- 원본 저장이 끝나고 색인 갱신이 실패하면 `confirmed:true`와 `index.status:'rebuild-required'`가 함께 올 수 있습니다. 원문 저장은 반복하지 않습니다. 누락된 색인, 오래된 클라이언트의 저장, 강제 종료, 색인 손상은 `scan:true`로 대조하고 `reindex`로 복구합니다. `compact`만으로 누락된 원문을 발견하지 못합니다.
- 프로젝트 이력 폴더 안의 CCA3.base, CCA3.intent, CCA3.change, CCA3.pages는 파생 정보입니다. 기존 이력 파일의 내용은 바꾸지 않습니다. 새 세대를 확인한 후 이전 색인 파일을 보관하며 삭제하지 않습니다. 복수의 기준 파일이 남으면 임의로 고르지 않습니다. 이름이 불명확한 파일이 있으면 먼저 확인합니다.
- 색인과 원본 사이에 원자적 트랜잭션은 없습니다. 색인이 비어 있어도 작업이 전혀 없다고 단정할 수 없습니다. 색인에 상태·개정 정보와 짧은 문구가 저장됩니다. 원본과 같은 수준의 접근 통제가 필요합니다.

## 처음 설정할 때

확인된 사용자 요청이 있을 때만 쓰기 연결을 만듭니다. 개체 생성은 `audit`에서 비어 있음이 확인된 새 전용 폴더에서만 합니다. 새 폴더에서 `NO_PROFILE`은 예상되는 상태입니다. 기존 개체의 프로필 누락은 복구 대상입니다.

```js
const write = connect(tools, folderUrl, {write:true})
const audit = await read({op:'audit'})
if (audit.entries !== 0) throw Error('NONEMPTY_FOLDER')
const a = await write({op:'init',allowWrite:true,
  data:{name:'모래',role:'연구원',preferences:['근거와 의견 구분']}})
const p = await write({op:'create',project,guard:a.guard,allowWrite:true,
  data:{goal:'문헌 검토',constraints:['원문과 요약 구분']}})
const t = await write({op:'create',...where,guard:p.guard,allowWrite:true,
  data:{goal:'근거 확인',status:'active',next:'표 1 대조',evidence:['표 1'],pending:'표본 수 확인'}})
const verified = await read({op:'boot',...where,guard:t.guard})
```

위 예제는 [첫 설정](BOOT.md#새-개체-만들기)을 대신하는 별도의 연구 프로젝트 예시입니다. `where`는 `{project,task}`입니다. **처음 설정할 때 기존 작업을 여는 boot 단계는 건너뜁니다.** 새 작업만 만들 때는 현재 프로젝트를 읽은 응답의 guard를 사용합니다. 쓰기 응답의 `confirmed:true`는 저장 내용을 재조회해 확인했다는 뜻입니다. 실제 작업의 완료나 결과의 진실성은 별도입니다.

## 수정과 과거 판본

```js
const now = await read({op:'boot',...where})
const saved = await write({op:'save',...where,allowWrite:true,guard:now.guard,
  data:{next:'표 2 대조'}})
const check = await read({op:'boot',...where,guard:saved.guard})
const prior = await read({op:'inspect',...where,revision:1})
```

`save`에 생략한 항목은 남습니다. 배열은 전달한 배열 전체로 교체합니다. 선택 항목을 지울 때만 `data:{},unset:['pending']`처럼 명시합니다. 필수 항목을 지우거나 같은 항목을 수정과 삭제에 동시에 넣을 수 없습니다. 변경이 없으면 unchanged가 true이고 새 파일을 쓰지 않습니다. 최근 100단계는 이전 판본의 참조를 따라 읽습니다. 그보다 먼 판본 또는 direct가 true인 조회는 보관 폴더의 이름을 대조해 지정 판본을 직접 읽습니다. 이때 verification 값은 snapshot-only입니다. 중간 판본 전체의 연결은 확인하지 않으며, 대상이 없거나 여러 개면 거부합니다. 보관 폴더 목록의 조회 비용은 판본 수에 따라 증가합니다. 명시적인 복원 요청이 있으면 아래처럼 과거 본문을 최신 판본 뒤에 추가합니다.

```js
const restored = await write({op:'restore',...where,revision:1,
  allowWrite:true,guard:prior.guard,historicalHash:prior.historicalHash})
```

| 범위 | 필수 | 선택 |
|---|---|---|
| 개체 | name, role | style, preferences[], skills[] |
| 프로젝트 | goal | constraints[], decision, references[] |
| 작업 | goal, status, next | summary, decision, failure, correction, evidence[], pending |

프로젝트와 작업 ID는 한글 음절, 영문자, 숫자, 밑줄, 붙임표로 1~40자입니다. ID는 파일 이름에도 노출됩니다. 상태는 open, active, blocked, done, cancelled 중 하나입니다. 목록은 최대 8개, 항목은 300자, 일반 문자열은 1,200자, 이름은 64자, 본문 JSON은 4,800자까지 허용합니다. 길이 기준은 JavaScript 문자열 길이입니다.

## 반복 탐색 비용

비공개 읽기 연결에서 색인 페이지를 최초 검증한 후 최대 32개를 연결 안에서만 유지합니다. Drive가 현재 파일의 SHA-256을 주고, 목록과 파일의 권한·위치·지문이 모두 맞을 때에만 해당 페이지의 본문 읽기를 생략합니다. 지문이 없으면 매번 다시 읽습니다. 연결의 `clearIndex()`로 지울 수 있습니다. 일반 작업·대화·프로필 본문에는 적용하지 않습니다. 후보를 쓸 때는 반드시 `expectedHash`로 원본을 확인하세요. 전체 검색이 끝나지 않았다면 `partial`을 확인하고 조회 범위를 조절하세요.
