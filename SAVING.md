# 작업 내용과 대화 메모를 함께 저장하기

**다음 할 일 한 줄만 바꾸려면** [대화에서 변경하는 방법](WORKSPACE.md#다음-할-일을-남기려면)을 사용하세요. 저장 응답이 끊겼다면 [원본부터 확인](RECOVERY.md)하세요.

작업에 ‘표 2 대조’를 남기고 대화 메모에는 ‘표 1 확인 완료’를 남길 수 있습니다. 두 기록을 각각 열어 원하는 값으로 바뀌었는지 확인하세요. 하나만 바뀌면 이전 대화에서 작업을 다시 열지 못할 수 있습니다.

## 한 작업과 대화를 함께 바꾸는 예제

기존 작업을 처음 대화에 연결할 때는 [시작 안내](BOOT.md)의 `pin`을 씁니다. 아래 예시에서는 별도의 문헌 검토 프로젝트를 사용합니다. `read`와 `write`는 같은 비공개 폴더에 연결한 읽기 함수와 쓰기 함수입니다. 저장은 현재 사용자가 승인한 변경에만 사용합니다.

```js
const project = '문헌', task = '표확인', thread = '검토A'
const current = await read({op:'resume', project, thread})
if (current.task !== task) throw Error('대상이 다릅니다')
const request = {
  op:'saveLinked', project, task, thread, allowWrite:true,
  guard:current.guard, data:{next:'표 2 대조'}, memo:{note:'표 1 확인 완료'}
}
const result = await write(request)
if (result.confirmed) {
  const check = await read({op:'resume', project, thread, guard:result.guard, format:'json'})
  console.log(check.modelInput.memory.task.rev)
}
```

- `guard`는 개체, 프로필, 프로젝트, 작업, 대화의 판본을 대조하는 값입니다. 쓰기 권한은 호스트와 호출자가 각각 허용해야 합니다.
- 작업은 `data`에 적은 필드만 수정합니다. 목록을 보내면 그 필드의 목록 전체가 바뀝니다. 선택 필드 삭제는 `unset:['pending']`처럼 지정합니다.
- `memo`는 기존 대화의 `quote`, `origin`, `note`, `decision`, `open` 중 지정한 필드만 갱신합니다. 생략하면 본문을 유지하고 작업 판본만 연결합니다. 다른 작업으로 옮기려면 원문과 대상을 다시 검토하고 `pin`을 사용합니다.
- 한 요청 안에서 원본을 함께 읽고 각 파일을 쓰기 전에 현재 판본을 다시 확인합니다. 결과가 같으면 새 판본을 만들지 않습니다.

## 보류한 작업을 재개하거나 확인 결과를 남길 때

작업을 보류·완료·취소에서 진행으로 바꿀 때는 같은 변경에 `status`와 `next`를 모두 적으세요. 재개할 행동을 지정하지 않으면 쓰기 전에 `REOPEN_NEXT_REQUIRED`로 멈춥니다. [현재 확인 결과와 출처](HANDOFF.md)는 `data.finding`에 한 묶음으로 저장합니다. 새 항목을 쓰기 전에 같은 폴더의 모든 도구를 v3.6.0 이상으로 맞추세요. 범위나 기간을 포함할 때는 모두 v4.2.0 이상이어야 합니다. 기존 원문과 변경 전후의 결과는 [판본 비교](HISTORY.md)로 대조할 수 있습니다.

## 한 프로젝트에서 골라 저장하기

작업마다 저장할 내용과 원래 판본을 지정합니다. 예시는 이미 존재하는 두 작업을 변경하며 첫 번째 작업의 대화만 함께 갱신합니다. 예제는 연속 저장과 따로 실행합니다.

```js
const project = '문헌', task = '표확인', thread = '검토A'
const first = await read({op:'resume', project, thread})
if (first.task !== task) throw Error('대상이 다릅니다')
const second = await read({op:'boot', project, task:'각주'})
const request = {
  op:'saveBatch', project, allowWrite:true,
  items:[
    {task, thread, guard:first.guard, data:{next:'표 2 대조'}, memo:{note:'표 1 확인 완료'}},
    {task:'각주', guard:second.guard, data:{status:'blocked', pending:'원본 대기'}}
  ]
}
const result = await write(request)
if (result.confirmed) {
  for (const row of result.results) {
    await read({op:'boot', project, task:row.task, guard:row.guard})
    if (row.thread) await read({op:'resume', project, thread:row.thread, guard:row.guard})
  }
}
```

- 기존 작업을 1~8개까지 고릅니다. 작업이나 대화가 중복되면 요청을 거부합니다. 각 작업에 대화를 하나까지 연결합니다. 대화를 생략하면 해당 작업을 가리키던 과거 대화는 새 판본과 불일치할 수 있습니다.
- 선택한 모든 항목의 현재 판본과 필드, 대화 관계를 먼저 검증합니다. 각 작업과 선택한 대화를 입력 순서대로 저장하고 마지막에 판본들을 함께 확인합니다. 작성 중 충돌하면 이미 반영된 결과를 유지하고 멈춥니다. 뒤 항목은 건너뜁니다.
- `results[i].guard`를 개별 재조회에 씁니다. `confirmed`는 선택한 원본의 확인 상태입니다. 색인 갱신은 `results[i].source.index`에서 별도로 확인합니다. 보류된 작업은 대화에 복귀해도 실행 후보를 제시하지 않습니다.

## 조회와 쓰기 순서

이전 이력 이동 직후의 목록에 바로 다음 항목도 포함합니다. 사이에 다른 Drive 동작이 없는 경우에만 다음 쓰기 직전의 검사에 같은 목록을 한 번 사용합니다. 해당 작업의 색인 쓰기가 다음 파일 전송까지 늦춰질 수 있습니다. 응답 유실이나 중단 후에는 목록을 다시 읽고 저장 예고와 색인의 차이를 확인합니다. 새 세션으로 조회 결과를 넘기지 않습니다.

## 도중에 끊기면

Drive에서 여러 파일을 한꺼번에 확정할 수 없습니다. 작업이 먼저 저장되면 대화는 잠시 이전 판본을 가리킵니다. 이때 일반 대화 복귀는 `STALE_CONTEXT`에서 멈춥니다. 저장 전에 같은 요청과 원래 guard를 안전한 비공개 위치에 보관하세요. 임의로 최신 guard로 교체하면 원래 의도를 검증할 수 없습니다.

1. 예외나 응답 유실, `confirmed:false`가 있으면 원본을 다시 조회합니다. `results`와 `stopped`는 진행 단서입니다. `source`는 작업, `link`는 대화입니다. 이미 반영된 작업은 유지됩니다.
2. 한 키에 현재 파일이 둘이면 아래 복구 예제의 `recovery`로 양쪽을 확인합니다. 제안한 내용과 직전 판본이 일치하고 승인되었을 때만 해당 키에 `repair`를 실행합니다. 같은 판본에서 갈라진 두 변경은 자동으로 선택하지 않습니다.
3. 다시 쓰도록 승인된 경우 `await write({...request,resume:true})`를 실행합니다. 저장된 직계 다음 판본은 이력 원문에서 같은 수정을 재현해 전체 필드가 맞을 때만 재사용합니다. 이후 변경이 섞였거나 본문이 다르면 다시 검토합니다. 아직 쓰지 않은 필드는 보관한 요청에 의존합니다.
4. 확인 후 원본을 다시 읽습니다. 색인 문제는 해당 작업의 `refresh` 또는 프로젝트의 `reindex`로 따로 확인합니다. 검색 문제 때문에 작업을 새로 저장할 필요는 없습니다.

### 복구할 위치 판단

| 관측한 상태 | 다음 행동 |
|---|---|
| 입력 오류 또는 오래된 판본으로 사전 검사 실패 | 쓰기 전에 멈춥니다. 원본을 다시 읽어 변경 범위를 검토합니다. |
| 작업 파일을 올리기 전에 중단 | 분산 폴더에 남은 저장 예고의 시각과 지문을 확인합니다. 원래 요청을 보존한 채 `resume:true`로 이어 씁니다. 필드 순서까지 그대로 유지하세요. |
| 현재 파일이 두 개 | 아래 절차로 원본과 제안을 대조한 뒤 승인된 직접 후속 판본만 정리합니다. |
| `stopped.stage`가 `conversation` | 해당 작업과 대화를 각각 조회합니다. 충돌을 해결한 후 원래 요청을 다시 사용합니다. |
| `verify`에서 중단하거나 응답 유실 | 모든 대상의 원본을 다시 확인합니다. 이미 완료한 단계는 `reused:true`로 표시됩니다. |
| `source.index.status`가 `rebuild-required` | 작업 판본을 재확인하고 색인을 따로 수리합니다. |

한 키의 두 판본을 확인하는 예입니다. 대화의 충돌은 `{project,thread}`를 지정합니다.

```js
const scope = {project, task:'각주'}
const plan = await read({op:'recovery', ...scope})
// plan.from, plan.to, plan.proposed, plan.guard를 원래 요청과 이력에 대조합니다.
// 승인받은 직접 후속 판본에만 아래 단계를 실행합니다.
if (plan.action === 'repair' && approved) {
  await write({op:'repair', ...scope, guard:plan.guard, allowWrite:true})
  const continued = await write({...request, resume:true})
}
```

`approved`는 호출자가 실제 대조와 승인을 거쳐 제공하는 값입니다. 보관한 요청과 별도로 `repair`가 필요할 수 있습니다. `repair`는 현재 파일 두 개 중 검증한 직전 파일만 이력으로 옮깁니다. 저장 예고가 중복되거나 판본이 갈라지면 자동 선택을 중단합니다. 일반 저장이나 구판에 시각이 없는 예고만 남은 경우 새 기록과 지문이 달라 색인에 미확인 표시가 남을 수 있습니다.

이 방식은 다른 세션의 동시 쓰기를 잠그지 않습니다. 저장 중에는 다른 작성자가 같은 대상을 갱신하지 않도록 조율하세요. 원래 요청을 잃어버리면 아직 쓰지 않은 문구를 자동으로 복원할 수 없습니다.

## 두 세션이 같은 작업을 변경한 경우

오래된 판본으로 저장하면 `STALE_CONTEXT`에서 멈춥니다. 변경 전에 읽은 작업의 guard와 당시에 적용하려던 필드로 대조합니다. 비교는 읽기 전용입니다.

```js
const preview = await read({op:'reconcile', project, task,
  guard:original.guard, data:{decision:'원본 확인 완료'}})
```

| state | 처리 |
|---|---|
| review | base, latest, proposed를 함께 검토합니다. 필드가 달라도 뜻이 충돌할 수 있습니다. 승인한 경우에만 suggestion의 data와 unset을 새 guard와 함께 save에 전달합니다. 대화도 갱신하려면 현재 연결을 먼저 검증합니다. |
| already-applied | 원하는 필드가 이미 일치합니다. 다시 쓰지 않습니다. |
| overlap | 같은 필드에 서로 다른 변경이 있습니다. conflicting 목록과 세 본문을 보고 내용을 결정합니다. |
| fork / conflict | 여러 현재 파일을 발견했습니다. variants를 보존합니다. 직접 이어진 두 판본만 recovery에서 대조할 수 있습니다. 같은 원본에서 갈라진 두 후속 판본은 별도 검토가 필요합니다. |

단일 작업의 같은 프로필과 프로젝트에서 최근 100회까지 이력을 거슬러 원래 판본을 찾습니다. 변경 목록은 이전 값과 현재 값 사이의 차이입니다. 중간에 되돌린 횟수까지 세지 않습니다. 목록형 필드는 통째로 비교합니다. 동시 쓰기 잠금과 자동 병합은 제공하지 않습니다.
