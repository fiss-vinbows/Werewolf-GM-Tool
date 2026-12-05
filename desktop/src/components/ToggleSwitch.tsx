// オン・オフを切り替えるスイッチ（見た目はスマートフォンの設定画面のトグル）。
export function ToggleSwitch({
  label,
  checked,
  onChange,
  title,
}: {
  label: string
  checked: boolean
  onChange: (checked: boolean) => void
  title?: string
}) {
  return (
    <label className="dt-switch" title={title}>
      <input type="checkbox" role="switch" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span className="dt-switch-track" aria-hidden="true">
        <span className="dt-switch-thumb" />
      </span>
      <span className="dt-switch-label">{label}</span>
    </label>
  )
}
