# SHATTERBELT（シャッターベルト）

砕けた巨大リング「グランド・リング」の残骸帯（砕帯）を舞台にした 3D アリーナ・シューター。

- **ルール（仕様）**: [Blood](https://github.com/anomalyco/blood) で書かれた `blood/game.blood`。
- **ブラウザ版**: 同じルールを JavaScript に移植し、three.js（WebGL）で描画する `web/`。

設計は [docs/DESIGN.md](docs/DESIGN.md) を参照してください。

## 遊び方（ブラウザ）

```sh
npm install
npm run serve          # http://localhost:8080 を開く
```

| 操作 | 内容 |
| --- | --- |
| マウス | 照準（画面クリックで視点を固定。感度・上下反転は設定画面） |
| W / A / S / D | 水平に移動（視線の上下に関係なく進む） |
| R / F | 上昇 / 下降 |
| 左クリック / Space | 射撃（押しっぱなし可） |
| Shift | ブースト（エネルギーを消費） |
| 1 / 2 / 3 / マウスホイール | 兵装切替（パルス・スピア / スラッグ・スピッター / ホーミング・バースト） |
| Esc | 一時停止（回収記録と設定） |
| 格納庫で 1〜0 / Enter | 強化の購入 / 次の宙域へ出撃 |

照準補助（設定で切り替え）: 照準が敵に重なると視点が少し遅くなり、直進する弾が近くの敵へ僅かに寄ります。

## 構成

| パス | 内容 |
| --- | --- |
| `blood/game.blood` | Blood 版のゲーム本体（仕様） |
| `blood/game_tests.blood` | Blood 版のテスト |
| `web/src/logic.js` | ルールの JS 移植（描画非依存、乱数・ウェーブは Blood と一致） |
| `web/src/render.js` | WebGL 描画（three.js） |
| `web/src/audio.js` | 効果音（Web Audio、音声ファイルなし） |
| `web/src/main.js` | 入力、固定 60Hz の更新ループ、HUD、格納庫・ポーズ・終了画面 |
| `index.html` | ページ本体 |
| `tests/logic.test.mjs` | JS 版のテスト（Blood の値との照合を含む） |
| `tools/blood.mjs` | Blood コンパイラ（WebAssembly 版、0.0.29）で型チェックとテスト |

## 開発

```sh
npm test               # JS 版のテスト（15 件）
npm run blood:check    # Blood 版の型チェック
npm run blood:test     # Blood 版の型チェック + テスト（約30秒）
```

## 注意

- ブラウザ版の描画は、コードとして作成し配信・モジュール解決まで確認しています。
  実機のブラウザでの目視確認は、この環境ではヘッドレスブラウザを入手できず未実施です。
- 難易度（敵の数・攻撃頻度）は自動操縦のボットで粗く確認しただけです。実プレイでの調整が必要です。
