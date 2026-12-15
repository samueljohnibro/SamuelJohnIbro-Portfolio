import {
  DEFAULT_FX_RATES,
  convertMinorMoney,
  formatMinorMoney,
} from '../data/servicesMeta.js'

function formatSignedDelta(deltaMinor, baseCurrency, displayCurrency, fxRates) {
  const val = Number(deltaMinor || 0)
  if (val === 0) return ''
  const sign = val < 0 ? '-' : '+'
  const absVal = Math.abs(val)
  const shownMinor =
    baseCurrency === displayCurrency
      ? absVal
      : convertMinorMoney(absVal, baseCurrency, displayCurrency, fxRates, {
          friendlyRound: true,
        })
  return `${sign}${formatMinorMoney(shownMinor, displayCurrency)}`
}

function OptionGroupBranch({
  group,
  baseCurrency,
  displayCurrency,
  fxRates,
  onSelectChoice,
}) {
  const isMulti = group.mode === 'multi'
  const depth = Number(group.depth || 0)

  return (
    <div
      className={`svc-opt-group${depth > 0 ? ` is-nested is-depth-${Math.min(depth, 3)}` : ''}`}
      data-option-group={group.id}
    >
      <div className="svc-opt-group-head">
        <span className="svc-opt-group-label">{group.label}</span>
        {isMulti && <span className="svc-opt-group-hint">Pick any</span>}
      </div>

      <div
        className="svc-opt-choices"
        role={isMulti ? 'group' : 'radiogroup'}
        aria-label={group.label}
      >
        {group.choices.map((choice) => {
          const isSelected = group.activeChoiceIds.includes(choice.id)
          const deltaLabel = formatSignedDelta(
            choice.computedDeltaMinor,
            baseCurrency,
            displayCurrency,
            fxRates
          )

          return (
            <button
              key={choice.id}
              type="button"
              role={isMulti ? 'checkbox' : 'radio'}
              aria-checked={isSelected}
              className={`svc-opt-pill${isSelected ? ' is-selected' : ''}${choice.hasChildren ? ' has-children' : ''}`}
              title={choice.note || choice.label}
              onClick={() => onSelectChoice(group.id, choice.id, isMulti)}
            >
              <span className="svc-opt-pill-main">
                {isMulti && (
                  <span className="svc-opt-check" aria-hidden="true">
                    {isSelected ? '✓' : '+'}
                  </span>
                )}
                <span className="svc-opt-pill-label">{choice.label}</span>
                {choice.hasChildren && (
                  <span className="svc-opt-branch-caret" aria-hidden="true">
                    {isSelected ? '▾' : '›'}
                  </span>
                )}
              </span>
              {deltaLabel && <span className="svc-opt-pill-delta">{deltaLabel}</span>}
            </button>
          )
        })}
      </div>

      {Array.isArray(group.activeChildren) && group.activeChildren.length > 0 && (
        <div className="svc-opt-children">
          {group.activeChildren.map((childGroup) => (
            <OptionGroupBranch
              key={childGroup.id}
              group={childGroup}
              baseCurrency={baseCurrency}
              displayCurrency={displayCurrency}
              fxRates={fxRates}
              onSelectChoice={onSelectChoice}
            />
          ))}
        </div>
      )}
    </div>
  )
}

export function ServiceOptionTreePicker({
  activeGroups = [],
  baseCurrency = 'USD',
  displayCurrency = 'USD',
  fxRates = DEFAULT_FX_RATES,
  onSelectChoice,
}) {
  if (!Array.isArray(activeGroups) || activeGroups.length === 0) {
    return null
  }

  return (
    <div className="svc-opt-tree">
      {activeGroups.map((group) => (
        <OptionGroupBranch
          key={group.id}
          group={group}
          baseCurrency={baseCurrency}
          displayCurrency={displayCurrency}
          fxRates={fxRates}
          onSelectChoice={onSelectChoice}
        />
      ))}
    </div>
  )
}
