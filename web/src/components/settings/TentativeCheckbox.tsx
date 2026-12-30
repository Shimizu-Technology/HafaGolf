import { SettingsCheckbox } from './SettingsFields';
import type { ChangeTournament, TournamentSettings } from './settingsForm';

/** Marks the date or the price as not confirmed. It and open online registration never go together. */
export function TentativeCheckbox({ what, event, change }: {
  what: 'date' | 'price';
  event: TournamentSettings;
  change: ChangeTournament;
}) {
  const field = what === 'date' ? 'tentative_date' : 'tentative_price';
  const blocked = event.registration_mode === 'regular' && !event[field];
  return (
    <SettingsCheckbox
      label={`The ${what} is tentative`}
      checked={event[field]}
      disabled={blocked}
      onChange={(value) => change(field, value)}
      help={blocked
        ? `Online registration is open. Close it before marking the ${what} tentative.`
        : `The event page says the ${what} is tentative, and online registration can’t open until you turn this off.`}
    />
  );
}
