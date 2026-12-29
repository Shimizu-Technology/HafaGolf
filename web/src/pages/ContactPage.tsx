import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { ArrowRight, Mail } from 'lucide-react';
import { PlatformSubpageLayout } from '../components/platform/PlatformSubpageLayout';
import { PLATFORM_CONTACT_EMAIL } from '../components/platform/platformContact';
import { clearPlan, planMessage, readPlan } from '../components/platform/planDraft';

type InquiryType = 'host_tournament' | 'join_tournament' | 'sponsorship' | 'general';

const INQUIRY_OPTIONS: Array<{ value: InquiryType; label: string }> = [
  { value: 'host_tournament', label: 'Run a tournament' },
  { value: 'join_tournament', label: 'Join an event' },
  { value: 'sponsorship', label: 'Sponsorship / demo' },
  { value: 'general', label: 'General question' },
];

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function ContactPage() {
  // What someone typed on the home page, if they came from there. All of it stays editable.
  const [plan] = useState(readPlan);
  const [inquiryType, setInquiryType] = useState<InquiryType>('host_tournament');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [organizationName, setOrganizationName] = useState(plan?.name ?? '');
  const [estimatedDate, setEstimatedDate] = useState('');
  const [message, setMessage] = useState(plan ? planMessage(plan) : '');
  const [website, setWebsite] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitted, setSubmitted] = useState<{ name: string; email: string } | null>(null);
  const [showEmailFallback, setShowEmailFallback] = useState(false);

  useEffect(() => {
    document.title = 'Contact | HafaGolf';
    clearPlan();
  }, []);

  const mailtoHref = `mailto:${PLATFORM_CONTACT_EMAIL}?subject=${encodeURIComponent(
    `HafaGolf inquiry${organizationName.trim() ? `: ${organizationName.trim()}` : ''}`
  )}&body=${encodeURIComponent(
    [
      name.trim() ? `Name: ${name.trim()}` : null,
      organizationName.trim() ? `Organization: ${organizationName.trim()}` : null,
      estimatedDate.trim() ? `Target date: ${estimatedDate.trim()}` : null,
      message.trim() ? `\n${message.trim()}` : null,
    ]
      .filter(Boolean)
      .join('\n')
  )}`;

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setShowEmailFallback(false);

    if (!name.trim()) {
      setError('Please enter your name.');
      return;
    }
    if (!email.trim() || !EMAIL_PATTERN.test(email.trim())) {
      setError('Please enter a valid email address.');
      return;
    }
    if (message.trim().length < 10) {
      setError('Please share a few details about your tournament or question (at least 10 characters).');
      return;
    }

    const apiUrl = import.meta.env.VITE_API_URL;
    if (!apiUrl) {
      setShowEmailFallback(true);
      setError('Direct form submission is currently offline. Use the email button below to send your note directly.');
      return;
    }

    const submittedName = name.trim();
    const submittedEmail = email.trim();

    setSubmitting(true);
    try {
      const res = await fetch(`${apiUrl}/api/v1/platform/inquiries`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({
          inquiry: {
            inquiry_type: inquiryType,
            name: submittedName,
            email: submittedEmail,
            organization_name: organizationName.trim(),
            estimated_date: estimatedDate.trim(),
            message: message.trim(),
            website,
          },
        }),
      });

      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (res.status >= 500) setShowEmailFallback(true);
        setError(body.error || 'Could not send your message right now. Please try emailing us directly.');
        return;
      }

      setSubmitted({ name: submittedName, email: submittedEmail });
    } catch {
      setShowEmailFallback(true);
      setError('Could not reach the server right now. You can send your note directly by email below.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <PlatformSubpageLayout
      title="Tell us about your tournament"
      subtitle="Send the basics. We write back, usually within one business day."
    >
      <div className="ph-contact">
        <div>
          {submitted ? (
            <div role="status">
              <h2 className="ph-display">Message received</h2>
              <p>
                Thanks, {submitted.name}. We’ll write back to <strong>{submitted.email}</strong> shortly.
              </p>
              <div className="ph-actions mt-6">
                <a href="/" className="ph-action ph-action-main">Back to HafaGolf</a>
                <button
                  type="button"
                  className="ph-action ph-action-text"
                  onClick={() => {
                    setSubmitted(null);
                    setMessage('');
                  }}
                >
                  Send another message
                </button>
              </div>
            </div>
          ) : (
            <form onSubmit={handleSubmit} noValidate>
              <fieldset disabled={submitting}>
                {plan && <p className="ph-contact-carried">We brought over what you tried on the home page. Change anything you like; nothing is sent until you press send.</p>}
                <fieldset className="ph-choices">
                  <legend>What is it about?</legend>
                  {INQUIRY_OPTIONS.map((option) => (
                    <button
                      key={option.value}
                      type="button"
                      aria-pressed={inquiryType === option.value}
                      onClick={() => setInquiryType(option.value)}
                      className="ph-contact-choice"
                    >
                      {option.label}
                    </button>
                  ))}
                </fieldset>

                <div className="ph-pairs">
                  <label>
                    <span>Your name</span>
                    <input type="text" required maxLength={120} autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} className="ph-contact-input" />
                  </label>
                  <label>
                    <span>Email address</span>
                    <input type="email" required maxLength={180} autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} className="ph-contact-input" />
                  </label>
                  <label>
                    <span>Organization or tournament (optional)</span>
                    <input type="text" maxLength={160} value={organizationName} onChange={(e) => setOrganizationName(e.target.value)} className="ph-contact-input" />
                  </label>
                  <label>
                    <span>Target event date (optional)</span>
                    <input type="text" maxLength={80} value={estimatedDate} onChange={(e) => setEstimatedDate(e.target.value)} placeholder="Fall 2027" className="ph-contact-input" />
                  </label>
                </div>

                {/* Hidden honeypot field */}
                <div className="hidden" aria-hidden="true">
                  <label>
                    Website
                    <input type="text" name="website" tabIndex={-1} autoComplete="off" value={website} onChange={(e) => setWebsite(e.target.value)} />
                  </label>
                </div>

                <label>
                  <span>How can we help?</span>
                  <textarea
                    required
                    rows={5}
                    maxLength={2000}
                    value={message}
                    onChange={(e) => setMessage(e.target.value)}
                    placeholder="How many players, which course, and what you need help with."
                    className="ph-contact-input"
                  />
                </label>

                {error && (
                  <div role="alert" className="ph-contact-error">
                    <p>{error}</p>
                    {showEmailFallback && (
                      <a href={mailtoHref}><Mail aria-hidden="true" size={18} /> Open in your email app instead</a>
                    )}
                  </div>
                )}

                <div className="ph-contact-send">
                  <button type="submit" disabled={submitting} className="ph-action ph-action-main disabled:opacity-60">
                    {submitting ? 'Sending…' : 'Send message'} <ArrowRight aria-hidden="true" size={18} />
                  </button>
                  <p>By sending this note you agree to our <a href="/privacy">Privacy Policy</a>.</p>
                </div>
              </fieldset>
            </form>
          )}
        </div>

        <aside>
          <h2 className="ph-display">Or just email us</h2>
          <a className="ph-contact-email" href={`mailto:${PLATFORM_CONTACT_EMAIL}`}>{PLATFORM_CONTACT_EMAIL}</a>
          <ul>
            <li>HafaGolf is made on Guam by Shimizu Technology.</li>
            <li>For tournaments on Guam, in the CNMI and across the Pacific.</li>
            <li>A walkthrough covers your site, sign-ups, sponsors, check-in and the raffle.</li>
          </ul>
        </aside>
      </div>
    </PlatformSubpageLayout>
  );
}

export default ContactPage;
