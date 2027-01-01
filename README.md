# SHATTERBELT（シャッターベルト）

砕けた巨大リング「グランド・リング」の残骸帯（砕帯）を舞台にした 3D アリーナ・シューター。
ゲームロジックは [Blood](https://github.com/anomalyco/blood) 言語で書かれています。

詳しい設計は [docs/DESIGN.md](docs/DESIGN.md) を参照してください。

## 構成

| パス | 内容 |
| --- | --- |
| `blood/game.blood` | ゲーム本体（世界観の文言、武装、敵、ウェーブ、アップグレード、難易度、`step` / `view`） |
| `blood/game_tests.blood` | テスト（`test "..." { assert ... }`） |
| `tools/blood.mjs` | 実際の Blood コンパイラ（WebAssembly 版、Blood 0.0.29）で型チェックし、REPL でテストを走らせる |

## 開発

```sh
npm install
npm run blood:check   # 型チェック
npm run blood:test    # 型チェック + テスト実行（約30秒）
```

## 現状

- `blood/game.blood` は Blood 0.0.29 の型チェックを通過。
- テスト 6 件（決定性、被弾と死亡、ウェーブ構成、600 フレームの安定性など）が通過。
- **未実装**: 3D 描画と入力の受け口。詳細は [docs/DESIGN.md](docs/DESIGN.md) の「実装状況」。
