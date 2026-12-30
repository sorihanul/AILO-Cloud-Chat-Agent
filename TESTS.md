# 내 컴퓨터에서 먼저 시험하기

실제 Google Drive에 연결하기 전에 가상의 기록으로 저장 과정을 살펴볼 수 있습니다. 실제 작업을 바로 시작하려면 [처음 사용하기](START_HERE.md)를 따르세요.

## Google 계정 없이 예제 실행하기

이 저장소 전체를 내려받아 압축을 풀고 `README.md`가 있는 폴더에서 터미널을 여세요. Node.js 22가 필요합니다. 아래 명령은 별도 패키지 설치 없이 실행합니다.

~~~sh
node scripts/verify.js
node scripts/try.js
~~~

첫 명령은 파일 내용과 `SHA256SUMS`를 비교합니다. 검사에 실패하면 같은 버전의 원본을 다시 확인하세요. 이 대조만으로 배포자의 신원을 확인할 수는 없습니다.

두 번째 명령은 모의 Drive에 표 검토 작업을 만듭니다. 화면에서 아래 네 줄을 확인하세요.

~~~text
모의 Drive · 처음 열기 → 표 1 확인
저장 제안 → 표 2 확인
모의 승인 후 새 연결 → 표 2 확인
앞선 판본 → 표 1 확인
~~~

변경 전 기록도 남아 있습니다. 실제 Google Drive 접근 권한과 대화 모델의 동작은 사용 환경에서 별도로 확인하세요.

## 개발자용 회귀시험과 인계 시험

~~~sh
node --test test/*.test.js
node scripts/transfer.js
~~~

두 번째 명령은 별도 프로세스에서 작업을 다시 여는 과정을 검사합니다.

## 복구 훈련과 이력 복원 시험

~~~sh
node test/restore-drill.js
node test/history-soak.js
~~~

첫 시험은 두 저장 방식에서 변경 요청 직전과 직후에 연결을 끊습니다. 이어 쓸 수 있는 경우와 새 폴더가 필요한 경우를 구분하고, 작업 목록과 원문을 다시 대조합니다. 두 번째 시험은 세 저장 방식에서 작업과 대화를 500번 변경한 뒤 판본을 복원하고 반복 요청으로 같은 판본이 더 생기는지 확인합니다.

## 10만 작업 모의 시험

~~~sh
node test/tree-benchmark.js --ticket
~~~

작업 분포와 목록 크기를 바꿔 대화 복귀에 필요한 호출 횟수와 응답 크기를 비교합니다. 실제 Drive의 지연 시간이나 사용 요금은 이 결과로 예측할 수 없습니다.

## 도입 전 확인

업무에 사용할 호스트와 비공개 시험 폴더에서 접근 권한, 저장, 새 세션에서 다시 열기, 별도 폴더 복원과 검색을 직접 점검하세요. [운용 안내](OPERATIONS.md)에서 보류 조건을 확인할 수 있습니다.

## 소스에서 다시 빌드하기

[저장 로직](cca.js), [Drive 연결](drive.js), [세부 기능](src/)을 수정할 때만 개발 도구를 설치하세요. 생성한 실행 파일 다섯 개는 직접 편집하지 않습니다.

~~~sh
npm ci --ignore-scripts
npm run build
npm run check
~~~

추가 예시는 `node demo.js`로, 조회와 복귀 비용은 `node test/memory-benchmark.js`, `node test/resume-benchmark.js`, `node test/first-benchmark.js`로 확인할 수 있습니다. 이력 보존 시험은 [복구 안내](SURVIVAL.md)를 참고하세요.

[처음으로](README.md) · [실행 파일 선택](LARGE_FOLDERS.md)
