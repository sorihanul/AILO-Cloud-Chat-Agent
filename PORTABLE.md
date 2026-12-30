# 기록을 백업하거나 새 폴더로 옮기기

대화나 모델만 바뀌었다면 [기존 폴더를 그대로 여세요](WORKSPACE.md). 백업 파일을 따로 보관할 때는 아래 1단계까지만 진행합니다. 다른 폴더로 옮길 때는 복제와 확인까지 마치세요.

1. 원본에 저장 중인 작업이 끝나면 다른 대화의 쓰기를 멈추세요.
2. 백업 파일에는 프로필과 작업, 대화 메모, 이전 기록이 들어갑니다. 원고나 사진 등 별도 파일은 직접 백업하세요.
3. 옮길 때는 **비공개 빈 폴더**를 준비하세요. 그 안에 프로필을 미리 만들지 마세요. 새 위치의 작업과 대화가 다시 열리고 검색 목록과도 일치하는지 확인할 때까지 원본을 보존하세요.

## 개발자용 이전 절차

아래 예시는 [휴대용판](cloud-agent-portable.js)으로 원본을 유지한 채 새 위치에 사본을 만듭니다. 원본과 대상 모두에서 다른 쓰기를 중지하세요.

## 1. 읽기 전용으로 백업

[시작 안내](BOOT.md)의 호스트와 같은 Drive 도구를 준비합니다. 비동기 실행 환경에서 아래처럼 호출합니다. CommonJS가 없으면 검토한 단일 파일과 같은 범위에서 `connectCloudAgent`를 사용합니다.

~~~js
const connect = require('./cloud-agent-portable.js')
const source = connect(tools, originalFolderId)
const backup = await source({op:'backup'})
const contents = JSON.stringify(backup.archive)
const expectedDigest = backup.digest
~~~

`contents`를 비공개 파일에 원문 그대로 저장합니다. `expectedDigest`는 별도로 신뢰할 수 있는 곳에 보관하세요. 본문은 평문이며 직접 저장한 민감한 내용이 포함될 수 있습니다. 채팅이나 공개 저장소에 올리지 마세요. 지문은 파일을 쓴 사람을 인증하지 않습니다. 재정렬하거나 고친 파일과 그 파일에서 새로 계산한 지문을 동시에 신뢰하지 마세요.

프로필, 프로젝트, 작업, 대화의 현재 파일에서 직전 참조를 따라가며 모든 연결된 판본의 본문과 시각을 확인합니다. 누락·충돌·연결 밖의 이력이나 읽는 도중 바뀐 현재 판본은 먼저 조사합니다. 별도의 사용자 파일, 채팅 전문, 검색용 색인과 임시 저장 예고는 백업 대상에서 제외합니다.

## 2. 복제 및 확인

이전할 때 새 폴더에 대규모 배치를 적용하려면 restoreBackup 요청에 targetLayout을 tree로 지정합니다. 생략하면 새 위치는 partitioned가 됩니다. 이미 시작한 복원에서는 기존 배치를 따라갑니다. [대규모 폴더 안내](LARGE_FOLDERS.md)를 참고하세요.

### 많은 판본을 옮길 때

한 작업의 여러 판본을 연속 복원할 때 모든 원문과 쓰기 의도를 보관하고, 검색 목록에는 그 작업의 마지막 판본을 한 번 반영합니다. 중간에 끊기면 목록의 `partial`, `unindexed`와 원문 이력을 함께 확인하세요. 일부만 복원한 대상에서 새 작업을 시작하지 마세요. 이전과 같은 백업과 확인값으로 중단 지점을 검사하고 `resume:true`로 이어갑니다.

최종 원문이 저장되어도 색인 갱신이 실패할 수 있습니다. 복원 직후 `indexWarnings`와 해당 프로젝트 `browse`의 상태를 함께 확인하세요. 완료된 복원을 반복해도 색인 자체를 고치지는 않습니다. 이력과 대상 확인 후 해당 작업의 `refresh`나 프로젝트 `reindex`를 사용합니다.

분산 배치의 백업과 복원 결과에 색인 목록에서 확인된 누락도 `indexWarnings`로 알립니다. `confirmed`는 원문 복원에 적용됩니다. 재개할 때 쓰기가 0건이어도 색인은 불완전할 수 있습니다. [복원 완료의 세 단계](OPERATIONS.md#복원-완료-확인)를 따르세요.

보관한 내용을 다시 읽어 `contents`와 별도 보관한 `expectedDigest`를 준비합니다. `newFolderId`에는 대상 폴더의 ID만 사용합니다.

~~~js
const write = connect(tools, newFolderId, {write:true})
const request = {op:'restoreBackup', archive:JSON.parse(contents),
  expectedDigest, confirmFolder:newFolderId, allowWrite:true}
const result = await write(request)
const check = await connect(tools, newFolderId)({op:'backup'})
if (!result.confirmed || result.destinationDigest !== check.digest)
  throw Error('복제 결과를 다시 확인하세요')
~~~

대상에는 새 파일 ID와 지문이 생깁니다. 대화가 가리키는 작업과 프로필, 프로젝트의 각 판본도 그에 맞게 변환합니다. 과거 판본을 가리키던 대화를 최신 판본에 강제로 연결하지 않습니다. 확인을 마친 뒤 사용 중인 폴더 주소를 대상 폴더로 바꿉니다. 기존 guard나 위치 정보는 새 폴더에서 다시 발급합니다. `indexWarnings`가 있으면 [색인 복구](RECOVERY.md)를 확인하세요.

## 3. 이전 도중 중단된 경우

우선 대상에서 읽기 전용 `backup`과 `audit`으로 현재 상태를 확인합니다. 이전 작업으로 생성한 전용 폴더와 원래 백업임이 확인되면 `await write({...request,resume:true})`로 이어갈 수 있습니다. 처음부터 순서대로 일치하는 판본만 재사용합니다. 수정된 대상을 덮어쓰지 않습니다. `written`은 이번에 쓴 판본 수, `reused`는 기존 판본 중 확인하고 건너뛴 수입니다.

모든 판본이 일치하고 새로 쓰지 않은 경우에는 같은 요청에서 검증한 전체 이력의 지문을 반환합니다. 다음 요청에서는 매번 다시 검사합니다. 일부라도 새로 썼다면 마지막에 독립적으로 전부 읽어 확인합니다.

현재 파일이 둘이면 [판본 복구](RECOVERY.md)를 먼저 검토하세요. 빈 이력 폴더, 합쳐지지 않는 분기, 이력 불일치가 있으면 무조건 재시도하지 마세요. 기존 결과를 보존하고 새 빈 폴더에 같은 백업을 복제하는 방법도 있습니다.

전체 이력에 비례해 읽기와 쓰기가 늘어납니다. 이 도구는 한 번에 호스트 메모리에 담을 수 있는 백업에 맞춰져 있습니다. 동일한 저장소를 여러 세션이 동시에 수정하는 동안의 원자적 복제는 보장하지 않습니다.
