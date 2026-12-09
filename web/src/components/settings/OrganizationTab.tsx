import { Plus, X } from 'lucide-react';
import { SettingsInput, SettingsSection, SettingsTextarea, settingsButton } from './SettingsFields';
import type { OrganizationDraft, UpdateOrganization } from './settingsForm';

export function OrganizationTab({ draft, update }: {
  draft: OrganizationDraft;
  update: UpdateOrganization;
}) {
  return (
    <>
      <SettingsSection title="Organization">
        <SettingsInput label="Organization name" required value={draft.name} onChange={(name) => update({ name })} />
        <SettingsInput
          label="Organization web address"
          required
          value={draft.slug}
          help="Use letters, numbers, and hyphens. Changing this can break links you’ve shared."
          onChange={(value) => update({ slug: value.toLowerCase().replace(/[^a-z0-9-]/g, '') })}
        />
        <div className="grid gap-4 sm:grid-cols-2">
          <SettingsInput label="Organization email" type="email" value={draft.contact_email} onChange={(contact_email) => update({ contact_email })} />
          <SettingsInput label="Organization phone" type="tel" value={draft.contact_phone} onChange={(contact_phone) => update({ contact_phone })} />
          <SettingsInput label="Organization website" type="url" value={draft.website_url} onChange={(website_url) => update({ website_url })} />
        </div>
      </SettingsSection>
      <SettingsSection title="Public events homepage">
        <SettingsInput label="Tagline" value={draft.homepage_tagline} onChange={(homepage_tagline) => update({ homepage_tagline })} />
        <SettingsTextarea label="Mission statement" rows={3} value={draft.homepage_mission} onChange={(homepage_mission) => update({ homepage_mission })} />
        <fieldset className="space-y-3">
          <legend className="font-medium text-gray-900">Homepage highlights</legend>
          <p className="text-sm text-gray-600">Show up to four facts, such as the number of events you’ve hosted.</p>
          {draft.homepage_stats.map((stat, index) => (
            <div key={index} className="grid gap-2 rounded-xl bg-gray-50 p-3 sm:grid-cols-[1fr_2fr_auto] sm:items-end">
              <SettingsInput
                label={`Value for highlight ${index + 1}`}
                value={stat.value}
                onChange={(value) => update({ homepage_stats: draft.homepage_stats.map((item, i) => i === index ? { ...item, value } : item) })}
              />
              <SettingsInput
                label={`Label for highlight ${index + 1}`}
                value={stat.label}
                onChange={(label) => update({ homepage_stats: draft.homepage_stats.map((item, i) => i === index ? { ...item, label } : item) })}
              />
              {draft.homepage_stats.length > 1 && (
                <button
                  type="button"
                  aria-label={`Remove highlight ${index + 1}`}
                  className={settingsButton}
                  onClick={() => update({ homepage_stats: draft.homepage_stats.filter((_, i) => i !== index) })}
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              )}
            </div>
          ))}
          {draft.homepage_stats.length < 4 && (
            <button
              type="button"
              className={settingsButton}
              onClick={() => update({ homepage_stats: [...draft.homepage_stats, { value: '', label: '' }] })}
            >
              <Plus className="h-4 w-4" aria-hidden="true" /> Add highlight
            </button>
          )}
        </fieldset>
      </SettingsSection>
      <SettingsSection title="Off-season page" description="This page appears when you turn on off-season mode in Organization Features below.">
        <SettingsInput label="Page title" value={draft.offseason_title} onChange={(offseason_title) => update({ offseason_title })} />
        <SettingsTextarea label="Message to visitors" rows={3} value={draft.offseason_message} onChange={(offseason_message) => update({ offseason_message })} />
        <div className="grid gap-4 sm:grid-cols-2">
          <SettingsInput label="Link label" value={draft.offseason_cta_label} onChange={(offseason_cta_label) => update({ offseason_cta_label })} />
          <SettingsInput label="Link address" type="url" value={draft.offseason_cta_url} onChange={(offseason_cta_url) => update({ offseason_cta_url })} />
        </div>
      </SettingsSection>
    </>
  );
}
