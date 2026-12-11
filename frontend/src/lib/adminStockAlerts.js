const CARD_DEFINITIONS = [
  { key: 'criticalGroups', title: 'Critical Groups', tone: 'critical', icon: 'warning' },
  { key: 'expiringSoon', title: 'Expiring Soon', tone: 'expiring', icon: 'clock' },
  { key: 'expired', title: 'Expired Units', tone: 'expired', icon: 'expired' },
  { key: 'writtenOff', title: 'Written Off', tone: 'writtenOff', icon: 'bin' },
];

const count = (n) => Number(n ?? 0).toLocaleString('en-GB');

/** Maps the backend alert response to independent, accessible dashboard card states. */
export function getAdminStockAlertCards({ alerts = null, loading = false, error = null } = {}) {
  if (loading) return { state: 'loading', cards: CARD_DEFINITIONS.map((card) => ({ ...card, state: 'loading' })) };

  const cards = CARD_DEFINITIONS.map((definition) => {
    const data = alerts?.[definition.key];
    if (error || !data) {
      return {
        ...definition,
        state: 'error',
        message: 'Could not load this stock alert.',
        retryLabel: 'Retry',
      };
    }

    if (definition.key === 'criticalGroups') {
      const state = data.count > 0 ? 'active' : 'clear';
      return {
        ...definition,
        state,
        displayIcon: state === 'clear' ? 'check' : definition.icon,
        value: data.count,
        subtitle: `Below ${data.criticalBelow} units each`,
        groupNames: Array.isArray(data.bloodGroups) ? data.bloodGroups : [],
        emptyMessage: 'None right now',
      };
    }

    // Units bank staff wrote off this UTC month across the city, with last month beside it. A record of what was
    // dealt with rather than a warning, so navy; green when nothing was written off this month. One line only.
    if (definition.key === 'writtenOff') {
      const units = data.units ?? 0;
      const lastMonth = data.lastMonthUnits ?? 0;
      const state = units > 0 ? 'active' : 'clear';
      return {
        ...definition,
        state,
        displayIcon: state === 'clear' ? 'check' : definition.icon,
        value: units,
        subtitle: `This month · ${count(lastMonth)} last month`,
        note: '',
        tooltip: 'Units written off by bank staff this month',
        emptyMessage: lastMonth > 0 ? `None this month · ${count(lastMonth)} last month` : 'None this month',
      };
    }

    const units = data.units ?? 0;
    const state = units > 0 ? 'active' : 'clear';
    return {
      ...definition,
      state,
      displayIcon: state === 'clear' ? 'check' : definition.icon,
      value: units,
      subtitle: `${data.batches ?? 0} batches · ${data.bloodBanks ?? 0} banks`,
      note: definition.key === 'expiringSoon'
        ? `within ${data.windowDays} days`
        : 'Awaiting write-off',
      tooltip: definition.key === 'expired' ? 'Waiting to be written off by bank staff' : null,
      emptyMessage: 'None right now',
    };
  });

  return { state: cards.some((card) => card.state === 'error') ? 'partial' : 'ready', cards };
}

export function getVisibleCriticalGroups(groupNames, maxVisible = 3) {
  const groups = Array.isArray(groupNames) ? groupNames : [];
  return {
    visible: groups.slice(0, maxVisible),
    remaining: Math.max(0, groups.length - maxVisible),
  };
}

/** The summary-card colour (summaryCards.css) for an alert card: green when there is nothing to report, otherwise its own. */
const SUMMARY_COLOURS = { critical: 'red', expiring: 'amber', expired: 'wine', writtenOff: 'navy' };

export function getAlertCardSummaryColour(card) {
  return card?.state === 'clear' ? 'green' : (SUMMARY_COLOURS[card?.tone] ?? 'navy');
}
