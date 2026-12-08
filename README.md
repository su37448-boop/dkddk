# 자몽소다의 음식가게 — PC·모바일 온라인 서버

EASY, HARD, BATTLE 게임 화면과 대결 서버를 하나의 Node.js 웹 서비스로 배포합니다.
기존 8가지 음식, 24가지 재료, 3개 조리대, 동일한 주문 10접시, 150초 제한, 친구 초대 URL/코드 및 모바일 화면을 유지합니다.

## 1. GitHub 저장소 만들기

1. https://github.com/new 에서 새 저장소를 생성합니다. 이름 예시: `grapefruit-soda-kitchen`.
2. 기존 ERP 저장소와 분리합니다. Private 또는 Public 모두 가능하며 Render에 접근을 허용해야 합니다.
3. 압축을 푼 뒤 이 폴더의 파일을 저장소 최상위에 업로드합니다. ZIP 자체나 폴더 한 겹을 올리지 않습니다.
4. `index.html`, `server.js`, `recipes.json`, `package.json`, `package-lock.json`, `render.yaml`, `README.md`, `.gitignore`를 올리고 Commit changes를 누릅니다. 숨김 파일 `.gitignore`는 선택 사항입니다.

## 2. Render 배포

1. https://dashboard.render.com 에 접속하여 GitHub 계정으로 로그인합니다.
2. New > Web Service에서 방금 만든 GitHub 저장소를 연결합니다. 저장소가 보이지 않으면 Render GitHub App의 저장소 접근 권한을 확인합니다.
3. 설정:
   - Name: `grapefruit-soda-kitchen` (원하는 이름 사용 가능)
   - Language / Runtime: `Node`
   - Branch: `main` (저장소 기본 브랜치가 다른 경우 그 이름)
   - Root Directory: 비워 둠
   - Build Command: `npm ci --no-audit --no-fund`
   - Start Command: `npm start`
   - Instance Type: `Free` (친구와 시험 이용)
   - Region: 한국에서 가까운 이용 가능한 리전 (Singapore가 있다면 선택)
   - Advanced > Health Check Path: `/api/health`
4. Deploy Web Service를 클릭합니다. 배포 상태가 Live가 되면 Render가 제공한 실제 HTTPS 주소를 사용합니다.

`render.yaml`은 Blueprint 배포를 원하는 경우에만 사용해도 됩니다. 위 Web Service 수동 설정과 Blueprint를 중복 배포할 필요는 없습니다.
별도 API 키, Supabase, GitHub Pages, 환경변수 입력은 필요하지 않습니다. Render가 PORT를 제공하고 기존 서버가 0.0.0.0에서 수신합니다. Node 22.x 버전은 package.json에 지정되어 있습니다.

## 3. 실제 접속 시험

- 발급된 HTTPS 주소 뒤에 `/api/health`를 붙이면 `{"ok":true,"game":"grapefruit-battle","version":1}`이 표시됩니다.
- 발급된 주소로 PC에서 접속합니다. EASY/HARD가 시작되는지 확인합니다.
- BATTLE을 선택하고 닉네임을 입력한 뒤 방을 생성합니다. 서버 주소 설정은 자동으로 채워지므로 바꿀 필요가 없습니다.
- 주소 + 방 코드 복사 버튼을 이용해 친구에게 보내세요.
- 친구는 모바일 데이터 또는 다른 Wi-Fi에서 같은 주소로 접속하여 닉네임과 방 코드로 입장합니다. 두 사람이 준비 완료를 누르고 대결합니다.

## 운영 제한

- 이 패키지는 배포할 수 있게 준비한 파일이며, 아직 실제 Render 계정에 배포하지 않았습니다.
- 무료 웹 서비스는 15분 동안 들어오는 트래픽이 없으면 중지될 수 있고 재접속 시 깨어나는 시간이 필요합니다. 무료 사용량 제한과 서비스 정책은 Render 대시보드에서 확인하세요.
- 대결방은 서버 메모리에 저장됩니다. 서버 재시작/재배포/휴면 시 기존 방과 진행 중인 기록이 없어집니다. 영구 순위표나 계정 데이터베이스는 제공하지 않습니다.
- 같은 대결방을 공유하려면 서버 인스턴스 1개를 사용하세요. 여러 인스턴스 간 상태 공유는 구현하지 않았습니다.
- 방 코드 기반의 소규모 친구 테스트용이며, 회원 인증이나 공개 대규모 운영에 필요한 악용 방지 및 부하 검증은 별도 작업입니다.

공식 문서: https://render.com/docs/web-services , https://render.com/docs/free
