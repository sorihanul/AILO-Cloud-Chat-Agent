# 중요한 기록을 따로 보관하고 복구하기

백업에는 **마지막으로 보관한 시점**까지 작성한 기록이 들어 있습니다. CCA는 자동으로 백업하지 않습니다. [파일 한 개로 백업](PORTABLE.md)할 수도 있고, 아래와 같이 백업 전용 폴더를 따로 둘 수도 있습니다.

| 준비물 | 용도 |
|---|---|
| 백업 | 기록 본문과 이전 버전을 담습니다. 평문이므로 비공개로 보관하세요. |
| 영수증 | 특정 시점에 보관한 기록과 지금의 기록이 같은지 대조할 때 씁니다. |
| 복구 카드 | 백업 위치와 내용을 확인할 정보를 담습니다. 카드만으로는 본문을 복원할 수 없습니다. |

원본, 백업, 영수증은 서로 다른 전용 폴더에 두세요. 복구 카드와 확인값은 그 밖의 안전한 곳에 보관하세요. 계정에 접근할 수 없을 때에 대비하려면 별도 오프라인 사본도 필요합니다.

> 원본을 바꾸지 말고 전체 이력에 문제가 없는지 먼저 점검해 줘. 문제가 있으면 멈추고 알려 줘. 백업할 위치와 내용을 내가 승인한 뒤에만 보관하고, 다시 열어 확인해 줘.

저장 응답만 끊겼다면 [저장 결과 확인](RECOVERY.md)부터 진행하세요. 백업을 되살릴 때는 [복구 카드로 새 폴더에 복원](#복구-카드로-새-대화에서-되살리기)하세요.

## 담당자용 이력 점검

[복구판](cloud-agent-recovery.js)을 호스트의 비동기 함수 안에서 사용합니다. 폴더 식별자와 진단 결과, 복구 카드, 지문은 모델에 전달하지 않습니다.

~~~js
const connect = require('./cloud-agent-recovery.js')
const protection = connect.protect(tools, sourceId)
const report = await protection.check('history')
~~~

- `structure`는 파일 구성과 누락, 충돌을 확인합니다.
- `current`는 현재 본문과 지문, 이력 폴더와 최신 대화 연결을 확인합니다.
- `history`는 남아 있는 과거 본문과 참조까지 확인합니다. 시작과 끝의 목록을 대조합니다.

`ok`는 해당 검사의 범위에서만 유효합니다. `review`는 대화가 이전 작업을 참조하거나 중복 위치가 있어 확인이 필요한 상태입니다. `blocked`이면 problems의 키·판본·원인을 확인하세요. 검사 호출 자체가 실패하면 결과 미확인입니다. 점검은 원본을 수정하지 않습니다. 색인 재구축은 [별도 절차](RECOVERY.md)를 따릅니다.

## 외부 영수증

원본과 영수증 폴더는 서로 독립된 비공개 전용 폴더로 정합니다. 이 기능에는 URL 대신 Drive 폴더 ID를 사용합니다. 원본 안에 새 폴더를 만들지 않습니다.

~~~js
const p = connect.protect(tools, sourceId, {receipts:receiptFolderId})
const view = await p.verify() // 기존 영수증을 먼저 조회
// 처음이고 확인한 원본이 맞을 때만 승인 후 실행
const saved = await p.issue({previous:null, digest:view.current.digest, approved:true})
const pin = saved.receipt.pin
const result = await p.verify(pin)
~~~

영수증에는 본문 없이 출처 지문, 전체 백업 지문, 개수, 순번, 직전 지문과 발행 시각이 있습니다. pin은 영수증 폴더 외부에도 따로 보관합니다. 같은 계정의 두 폴더가 함께 과거로 돌아가면 독립된 pin 없이는 놓칠 수 있습니다. 전체 이력을 읽으므로 매 질문에 호출하지 않습니다.

- same은 해당 영수증과 일치합니다. unanchored는 기준이 없습니다.
- regressed는 기록 수 또는 판본 수가 줄었고, diverged는 같은 판본 수에서 내용이 바뀌었습니다. 다른 원본은 different-source입니다. 발행을 차단합니다.
- changed는 판본 수가 늘어난 상태로 정상 연장인지 자동 판단할 수 없습니다. 보관본과 변경을 대조하고 승인한 경우에만 previous에 이전 pin을 넣고 reviewedChange를 true로 설정해 다음 영수증을 발행합니다.
- 영수증의 마지막 파일을 열고 번호 연속성과 직전 이름 지문을 확인합니다. 이전 영수증 파일 모두의 본문을 읽는 검사는 생략합니다. 영수증 응답을 잃으면 verify()로 먼저 확인합니다. 동시 발행으로 순번이 갈라지면 자동 선택하지 않습니다. 모든 대조는 읽은 시점에 한정됩니다.

## 분리 보관과 복원

원본·영수증·보관본·새 복원 대상은 서로 안에 들어 있지 않은 별도 비공개 폴더로 준비합니다. 영수증과 백업은 각각 자신의 전용 폴더에 추가됩니다. 다른 앱의 파일을 섞지 마세요.

~~~js
const safe = connect.protect(tools, sourceId, {receipts:receiptFolderId, backups:backupFolderId})
const packed = await safe.storeBackup({pin, approved:true})
const proof = await safe.inspectBackup(packed.digest)
~~~

발행한 영수증의 지문과 현재 전체 기억이 같을 때만 저장합니다. 조각을 재조회한 뒤 마지막으로 완료 표지를 씁니다. 응답 유실 후 `listBackups()`는 발견한 후보만 보여 줍니다. 별도로 신뢰하는 digest로 검사하세요. 미완료인 경우 같은 저장을 다시 실행하면 일치한 조각만 재사용합니다. 변조·중복·누락은 임의로 덮어쓰지 않습니다.

**다른 곳에 보관할 최소 정보**는 원본 폴더 ID, 백업 폴더 ID와 신뢰하는 전체 백업 digest입니다. 영수증 pin과 백업 digest는 서로 다릅니다. 백업은 평문입니다. 계정 전체를 잃는 경우에 대비해 [오프라인 백업](PORTABLE.md)도 보관하세요.

~~~js
const rescue = connect.protect(tools, sourceId, {backups:backupFolderId})
const outcome = await rescue.restore({digest, destination:newId, confirmFolder:newId, approved:true})
~~~

실제 복원 대상을 검토하고 승인한 뒤 실행합니다. 원본이나 영수증 폴더에 접근하지 않고도 보관본을 다시 읽습니다. 원래 폴더에는 쓰지 않습니다. 중단 시 목적지 확인을 먼저 하고 동일한 내용이 앞부분부터 일치할 때만 resume을 true로 추가합니다. [이전과 대조](PORTABLE.md)에서 복원 후 달라지는 지문을 확인하세요.

## 복구 카드로 새 대화에서 되살리기

복구 카드로 새 위치에 복원할 때만 targetLayout으로 tree 또는 partitioned를 선택할 수 있습니다. 재개할 때는 앞서 지정한 배치를 유지합니다. [대규모 폴더 안내](LARGE_FOLDERS.md)를 참고하세요.

백업을 완료한 호스트에서 다음 한 줄을 실행합니다.

~~~js
const card = await safe.recoveryCard(packed.digest)
~~~

이 카드의 JSON을 다른 곳에 비공개로 보관합니다. 카드 발급 시 조각을 다시 읽어 확인합니다. 카드에는 형식, 원본 폴더 ID, 백업 폴더 ID, 백업 지문만 들어갑니다. 카드와 함께 최신 영수증 pin을 별도로 보관하세요. 카드 자체에는 기억 본문이나 접근 권한이 없습니다. 백업이 새로 생기면 해당 시점의 카드도 보관합니다. 출처가 불분명한 카드로 복원하지 마세요.

새 호스트에서는 접근 가능한 백업 폴더와 따로 보관한 카드, 쓰기 권한이 있는 새 비공개 빈 폴더가 필요합니다. 아래 코드는 호스트가 카드를 JSON으로 읽고 목적지를 확인한 후에만 실행합니다.

~~~js
const connect = require('./cloud-agent-recovery.js')
const rescue = connect.rescue(tools, card)
const snapshot = await rescue.inspect()
// snapshot의 지문과 판본 수를 확인하고 새 폴더에 쓰기를 승인한 뒤 실행
const restored = await rescue.restore({
  destination:newId, confirmFolder:newId, approved:true
})
const health = await connect.protect(tools, newId).check('history')
~~~

복원 도중 응답을 받지 못했다면 복원 대상부터 검사합니다. 보관본과 처음부터 연속으로 일치할 때만 같은 요청에 `resume:true`를 넣습니다. 두 판본이 동시에 보이면 [중단 복구](RECOVERY.md)를 먼저 진행합니다. 불확실하면 원본과 중간 결과를 보존하고 다른 빈 폴더에서 새로 시작하세요. 복원 후 시간·내용·대화 연결을 대조하고 사용할 새 위치를 명시적으로 선택합니다. 새 위치에는 새 지문이 부여되므로 다음 영수증도 별도 폴더에서 시작합니다.

## 두 대화가 같은 작업을 바꾼 경우

1. 기존 작업명, 읽었던 guard와 제안한 변경만 q에 남깁니다. 예를 들어 `const q = {project, task, guard, data:{next:"다음 실험"}}`입니다.
2. `const v = await p.reviewConflict(q)`로 원래 값, 최신 값, 제안 및 누락 여부를 읽습니다. other는 유지하고 proposed는 적용하며 same은 다시 쓰지 않습니다. choose는 항목별로 latest 또는 proposed를 지정합니다.
3. 사람이 변경 전체와 결정을 확인한 경우에만 `await p.resolveConflict(q, {token:v.token, approved:true, choices:{next:"latest"}})`처럼 호출합니다. choose가 없으면 choices를 생략합니다. 검토 이후 판본이 바뀌면 다시 검토합니다.
4. fork라면 원본에서 우열을 정하지 않습니다. 공통 원본의 직계 후속판 하나를 확인하면 `{token:v.token, approved:true, variant:선택한지문, newTask:"검증사본"}`으로 새 작업에 복사할 수 있습니다. 다른 후속판도 별도로 보존 가능합니다. 기존 갈림과 대화 연결은 그대로 남습니다. conflict 상태는 별도 진단이 필요합니다.

토큰은 검토 때의 상태 대조에만 사용합니다. 원격 잠금은 없습니다. 추가 동시 저장, 응답 유실 또는 중단이 생기면 원본과 새 이름을 다시 열어 확인하세요. 대화가 이전 작업을 가리키면 대상과 내용을 확인하고 별도로 연결해야 합니다.

## 검사의 비용과 범위

평소에는 지정한 작업이나 대화만 엽니다. 대량 변경·이전 전에는 전체 이력을 검사하고, 완료한 작업을 보관할 때 외부 영수증과 백업을 대조합니다. 전체 검사는 모든 기록을 읽으며 데이터가 늘수록 비용과 필요한 메모리도 늘어납니다. 전체 이력이 긴 경우 호스트 시간 제한을 확인하세요. [복구 훈련](TESTS.md)으로 중단 시 처리 순서를 점검하세요.

가속 시험은 `node test/survival-soak.js`로 재현합니다. 각 저장 방식에서 작업과 대화를 500회 갱신하고, 1,005개 판본 중 첫 작업 본문을 손상시켜 이전 보관본으로 복원합니다. 색인 파일은 복원 시 재구성합니다. 이 시험은 실사용 연수나 장애 확률을 측정하지 않습니다.
