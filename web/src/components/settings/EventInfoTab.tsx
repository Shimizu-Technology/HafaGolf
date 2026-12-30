import { Plus, X } from 'lucide-react';
import { SettingsCheckbox, SettingsInput, SettingsSection, SettingsTextarea, settingsButton } from './SettingsFields';
import { TentativeCheckbox } from './TentativeCheckbox';
import { clampCourseHoleCount, createCourseConfig, MAX_COURSE_HOLES, type TournamentDraftProps } from './settingsForm';

export function EventInfoTab({ event }: {
  event: TournamentDraftProps | null;
}) {
  if (!event) {
    return (
      <p className="rounded-xl bg-white p-4 text-gray-600">
        Create or select an event to edit tournament details, schedule, and starting courses.
      </p>
    );
  }

  return <EventDetails {...event} />;
}

function EventDetails({ tournamentSettings: event, handleTournamentChange: change }: TournamentDraftProps) {
  return (
    <>
      <SettingsSection title="Tournament">
        <SettingsInput label="Event name" required value={event.name} onChange={(value) => change('name', value)} />
        <div className="grid gap-4 sm:grid-cols-2">
          <SettingsInput label="Event date" type="date" value={event.event_date.slice(0, 10)} onChange={(value) => change('event_date', value)} />
          <SettingsInput label="Format name" value={event.format_name} onChange={(value) => change('format_name', value)} />
          <SettingsInput label="Venue name" value={event.location_name} onChange={(value) => change('location_name', value)} />
          <SettingsInput label="Venue address" value={event.location_address} onChange={(value) => change('location_address', value)} />
        </div>
        <TentativeCheckbox what="date" event={event} change={change} />
        <p className="text-sm text-gray-600">
          Scoring format <strong className="capitalize">{event.tournament_format?.replace(/_/g, ' ') || 'Scramble'}</strong>. Contact support to change it.
        </p>
        <SettingsCheckbox
          label="Show on HafaGolf public directory"
          checked={event.directory_listed}
          onChange={(value) => change('directory_listed', value)}
          help={
            event.public_listed
              ? 'Display this tournament on golf.shimizu-technology.com so golfers can discover it and click through to your site. Only published events with a configured web domain appear.'
              : 'This tournament is currently unlisted on its own site (public_listed is off), so it will not appear in the HafaGolf directory until public listing is enabled.'
          }
        />
      </SettingsSection>
      <SettingsSection title="Schedule and event details">
        <div className="grid gap-4 sm:grid-cols-2">
          <SettingsInput label="Check-in time" value={event.check_in_time} onChange={(value) => change('check_in_time', value)} />
          <SettingsInput label="Start time" value={event.start_time} onChange={(value) => change('start_time', value)} />
        </div>
        <SettingsTextarea label="Event schedule" rows={3} value={event.event_schedule}
          onChange={(value) => change('event_schedule', value)} />
        <SettingsTextarea label="About the event" rows={4} value={event.tournament_info}
          onChange={(value) => change('tournament_info', value)} />
      </SettingsSection>
      <SettingsSection title="Event contact">
        <div className="grid gap-4 sm:grid-cols-2">
          <SettingsInput label="Contact person" value={event.contact_name} onChange={(value) => change('contact_name', value)} />
          <SettingsInput label="Event phone" type="tel" value={event.contact_phone} onChange={(value) => change('contact_phone', value)} />
          <SettingsInput label="Event email" type="email" value={event.contact_email} onChange={(value) => change('contact_email', value)} />
        </div>
      </SettingsSection>
      <SettingsSection title="Starting courses" description="Set up the courses and starting slots used for groups and check-in.">
        <div className="grid gap-4 sm:grid-cols-2">
          <SettingsInput label="Teams per starting slot" type="number" min={1} max={4}
            value={event.teams_per_start_position} onChange={(value) => change('teams_per_start_position', value)}
            help={`${Number(event.team_size) * Number(event.teams_per_start_position)} players per starting slot.`} />
          <SettingsInput label="Starting slots per hole" type="number" min={1} max={26} placeholder="Unlimited"
            value={event.start_positions_per_hole} onChange={(value) => change('start_positions_per_hole', value)}
            help="Leave blank to allow as many slots as needed." />
        </div>
        {event.course_configs.map((course, index) => (
          <div key={course.key} className="grid gap-3 rounded-xl border border-gray-200 bg-gray-50 p-3 sm:grid-cols-[1fr_8rem_auto] sm:items-end">
            <SettingsInput label={`Course ${index + 1} name`} value={course.name}
              onChange={(name) => change('course_configs', event.course_configs.map((item) => item.key === course.key ? { ...item, name } : item))} />
            <SettingsInput label="Holes" type="number" min={1} max={MAX_COURSE_HOLES} value={course.hole_count}
              onChange={(value) => change('course_configs', event.course_configs.map((item) => item.key === course.key
                ? { ...item, hole_count: clampCourseHoleCount(Number(value)) } : item))} />
            <button type="button" aria-label={`Remove course ${index + 1}`} className={settingsButton}
              disabled={event.course_configs.length <= 1}
              onClick={() => change('course_configs', event.course_configs.filter((item) => item.key !== course.key))}>
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        ))}
        <button type="button" className={settingsButton}
          onClick={() => change('course_configs', [...event.course_configs, createCourseConfig()])}>
          <Plus className="h-4 w-4" aria-hidden="true" /> Add course
        </button>
      </SettingsSection>
    </>
  );
}
