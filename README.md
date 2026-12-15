# scoop me 프로토타입

일상의 색을 스쿱(수집)하고 기록하는 앱의 웹 프로토타입입니다. 빌드 과정 없이 정적 파일로 동작합니다.

## 폴더 구조

```
scoop-me/
├── index.html        화면 뼈대
├── css/
│   └── styles.css    스타일
└── js/
    ├── content.js    문구 (공지, FAQ, 약관, 개인정보 처리방침)
    └── app.js        화면 동작과 기능
```

## 로컬에서 실행

`index.html`을 브라우저로 열면 됩니다. 카메라 기능은 `localhost` 또는 HTTPS 주소에서만 동작하므로, 카메라가 필요하면 아래처럼 로컬 서버로 여세요.

```bash
npx serve .
```

## 주의할 점

- 로그인(Google/Apple)은 시뮬레이션입니다. 실제 소셜 로그인과 서버 저장은 연결되어 있지 않습니다.
- 기록은 브라우저의 localStorage에 저장됩니다. 다른 기기나 브라우저와 공유되지 않습니다.
- 카메라 권한이 막혀 있으면 권한 안내 화면이 나오고, 앨범에서 사진을 고를 수 있습니다.
- 법률 문구와 공지는 예시입니다. 출시 전에 `js/content.js`의 대괄호 `[ ]` 항목을 실제 정보로 채워 주세요.

## GitHub에 올리기

```bash
git init
git add .
git commit -m "Initial prototype"
git branch -M main
git remote add origin https://github.com/SoyoungPM/scoop-me.git
git push -u origin main
```

## Vercel 배포

1. [vercel.com](https://vercel.com)에 GitHub 계정으로 로그인합니다.
2. **Add New > Project**를 누르고 `scoop-me` 저장소를 Import 합니다.
3. 설정 화면에서 다음과 같이 둡니다.
   - Framework Preset: **Other**
   - Build Command: 비워 둠
   - Output Directory: 비워 두거나 `.`
4. **Deploy**를 누릅니다. 배포가 끝나면 주소가 생성됩니다.

이후 `main` 브랜치에 push 할 때마다 자동으로 다시 배포됩니다.
