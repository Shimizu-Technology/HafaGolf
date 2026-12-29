import React from 'react';
import { useSearchParams } from 'react-router-dom';
import { PublicMessage } from '../components/themes/sites/PublicMessage';
import { withPreservedOrgParam } from '../utils/homepageConfig';

/**
 * Where the payment page sends someone who left it. The address proves nothing about the payment
 * or the entry, and anyone can open it, so this says neither. The sign-up page asks the server.
 */
export const PaymentCancelPage: React.FC = () => {
  const [params] = useSearchParams();
  const slug = params.get('tournament_slug');
  const event = slug ? `/${encodeURIComponent(slug)}` : '/';
  const toEntry = Boolean(slug && params.get('registration_id'));
  const to = withPreservedOrgParam(toEntry ? `${event}/register` : event, params.toString());

  return (
    <PublicMessage title="Back from paying?" action={{ label: toEntry ? 'Go to sign-up' : slug ? 'See the event' : 'Go to the home page', to }}>
      This page can’t tell whether a payment went through. Your card or bank account will show it.
      If you’re not sure, ask the organizer before you pay again.
      {toEntry && ' If you still need to pay for an entry you saved in this tab, you’ll find it on the sign-up page.'}
    </PublicMessage>
  );
};
