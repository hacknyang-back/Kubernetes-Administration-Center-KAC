# 큐브(Cube) 그림의 출처

| | |
|---|---|
| 원본 | HackNyang 홈페이지에서 큐브의 카드에 쓰는 그림 <https://hacknyang-back.github.io/img/face/cube.webp>. 2026-12-26에 받아 고치지 않고 `docs/brand/cube-card.webp`로 두었다. |
| 무엇인가 | 보라색 고글과 헤드폰을 쓰고 책상에서 컴퓨터를 보는 하얀 고양이 |
| 만든 방법 | `python3 scripts/brand_crop.py`가 홈페이지와 같은 굵기와 색의 테두리(`#8d5cf6`, 바깥 선 `#3b2519`)를 두르고 줄인다. 배경, 몸, 소품까지 그대로 쓴다. 고양이를 다시 그리거나 색을 바꾸지 않았다. 스크립트는 [LAC v1.3.1의 것](https://github.com/hacknyang-back/Linux-Administration-Center-LAC/blob/v1.3.1/scripts/brand_crop.py)을 본보기로 했다. |
| v0.7.1 전 | v0.1.0부터 v0.7.0까지는 코드로 그린 회색 로봇 고양이와, 메뉴 맨 위의 육각형 기호를 썼다. 홈페이지와 제품의 고양이를 같게 하려고 바꾸었다. |

## 파일

| 파일 | 크기 | SHA-256 | 쓰는 곳 |
|---|---|---|---|
| `docs/brand/cube-card.webp` | 300 × 300, 네모 | `5b56dab18e2ed04c4e1d1a4004695a5257b96ecd7eb02676af1dadb4e10a564a` | 모든 그림의 원본 |
| `apps/web/public/img/cube-240.png` | 240 × 240, 둥근 카드 | `df837598aeb8439ffbdd78638f91a79d4f3325ebdb552e5b68039b142404cb40` | 화면 속 큐브 (64~120 px) |
| `apps/web/public/img/cube-96.png` | 96 × 96, 둥근 카드 | `f9e001facb803d4a083e927b375c418c01944720a0792132b06f2fd81391921c` | 메뉴 맨 위 (36~42 px), 한 줄 안내 (44 px) |
| `apps/web/public/img/cube-tab-64.png` | 64 × 64, 얼굴 가까이 | `d1695f51782f9598b8ffe445a6dae63fd1e94f844ea28361ae54826c1d503a38` | 브라우저 탭 |
| `apps/web/public/img/cube-tab-32.png` | 32 × 32, 얼굴 가까이 | `3209db957b31fbe4f4b0344bc9200b4c773d3ab4bcad4d301edfbc7b773848eb` | 브라우저 탭 |
| `apps/web/public/img/cube-touch.png` | 180 × 180, 네모 | `b0c85b8a78b71bff6c0cc8089b3fad90208e8df45965baaef21c7b1e78a4a76f` | 휴대폰의 홈 화면 (모서리는 휴대폰이 깎는다) |
| `docs/images/kac.svg` | 배너, 안에 284 × 284 카드 | `edb7eedccfe1437e86dd731e928198b015b2dffb71f475d75f3ea7d06c44194f` | README |

확인하기: `sha256sum docs/brand/cube-card.webp apps/web/public/img/*.png docs/images/kac.svg`

## 규칙

- 그림이 스스로 둥글고 테두리가 있다. 화면에서 따로 바탕을 깔거나 선과 그림자를 두르지 않는다.
- 탭 아이콘은 16~32 px로 아주 작아서, 같은 그림을 얼굴 쪽으로 가까이 잡았다. 자르는 네모가 원본 밖으로 나가면 검은 띠가 생기므로, 스크립트가 먼저 확인하고 멈춘다.
- 얼굴은 하나다. 경고나 기쁨은 표정이 아니라 옆의 글이 알린다.
- 원본은 300 × 300 px이다. 2배율 화면에서 약 150 px까지 선명하다. 더 큰 그림이 필요하면 이것을 늘리지 않고 새 원본을 받는다.
