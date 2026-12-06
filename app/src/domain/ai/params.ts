// AIの調整用パラメータ。アプリでは既定値を使い、シミュレーション（src/sim）で値を変えて比較する。
export type AiParams = {
  // 評価点（5-4-4a）：投票先の霊媒結果に応じて投票者に付ける点。
  normalWolf: number // 通常投票で人狼へ投票
  normalHuman: number // 通常投票で人間へ投票
  runoffWolf: number // 決選投票で人狼へ投票
  runoffHuman: number // 決選投票で人間へ投票
  // 評価点を選ばれやすさに変える強さ。評価点が weightScale 低いと選ばれやすさ2倍。
  weightScale: number

  // ---- 推理（domain/ai/inference.ts、2026-10-18追加） ----
  // true なら、決め手のない場面（予言者の片黒・霊媒結果の割れ・評価点・ランダム）を推理で判断する。
  inference: boolean
  wolfOnWolfVote: number // 人狼が仲間に1票入れるごとの起こりやすさ（身内切り。1なら考慮しない）
  fakeBlackOnMate: number // 人狼の偽予言者・偽霊媒師が仲間に黒を出す起こりやすさ
  villageEvilClaim: number // 村人陣営の人が人狼CO・狂人COする起こりやすさ
  hiddenTrueRole: number // 本物の予言者・霊媒師が名乗り出ず、対抗だけがいる起こりやすさ
  madmanWeight: number // 投票先の点数で、狂人である確率を人狼の何倍として数えるか
  trueRoleKeep: number // 本物の役職者である確率を、投票先の点数から差し引く割合（村の役職者を失う損失）
  pickSharpness: number // 人狼確率の差をどれだけ強く選ばれやすさに反映するか（大きいほど最有力に集中）
  votedBonus: number // すでに票が入っている人の選ばれやすさの倍率（票を散らさないため）
  // 人狼AIが、対抗の出ている予言者・霊媒師のうち本物らしい人を襲撃するか。
  // 2026-10-18：推理する村人に対しては、襲撃された人が本物と確定して結果を信用されるため逆効果だった
  // （全員AIで村人陣営の勝率 84.4％→91.6％）。暫定で使わない。
  attackLikelyTrue: boolean
  // 狩人AIの区分抽選で、予言者COが3人以上出ていて、そのうち2人以上が処刑された後は、
  // 確定霊媒師（初日からの単独CO）の区分の重みをこの倍率にする（2026-12-06。1なら等確率のまま）。
  confirmedMediumGuardWeight: number
}

// 2026-10-09：全員AIのシミュレーション（src/sim）の結果から、通常投票の人狼への点を＋20→＋40、
// 強さを20→10に変更（村人陣営の勝率 34.1％→37.4％）。決選の点は据え置き。
export const DEFAULT_AI_PARAMS: AiParams = {
  normalWolf: 40,
  normalHuman: -10,
  runoffWolf: 5,
  runoffHuman: -3,
  weightScale: 10,
  inference: true,
  wolfOnWolfVote: 0.3,
  fakeBlackOnMate: 0.3,
  villageEvilClaim: 0.02,
  hiddenTrueRole: 0.2,
  madmanWeight: 0.3,
  trueRoleKeep: 1.0,
  pickSharpness: 6,
  votedBonus: 1.5,
  attackLikelyTrue: false,
  confirmedMediumGuardWeight: 3,
}

// 推理を使わない従来の判断（比較用）。
export const LEGACY_AI_PARAMS: AiParams = { ...DEFAULT_AI_PARAMS, inference: false }
