// Rules and labels for the Messages page (ALG4-105). Plain functions with no React or network code,
// so they can be tested with `node --test`.

export const STAFF = 'staff';

// The broker and the underwriter assigned to an application can message each other (a "staff"
// conversation the borrower is not part of).
export function canMessageColleague(application, uid) {
  if (!uid || !application?.brokerId || !application?.bankOfficerId) return false;
  return application.brokerId === uid || application.bankOfficerId === uid;
}

// Who a broker or underwriter writes to about an application: "underwriter" or "broker".
export function colleagueLabel(application, uid) {
  return application?.brokerId === uid ? 'underwriter' : 'broker';
}

const ROLE_NAMES = {
  retail_borrower: 'Borrower',
  mortgage_broker: 'Broker',
  underwriting_bank_officer: 'Underwriter',
};

// The other person in a conversation, e.g. {name: 'Orla Officer', role: 'Underwriter'}. AL-Core
// leaves the interlocutor out when that person has no profile.
export function otherPerson(conversation) {
  const role = ROLE_NAMES[conversation?.interlocutor?.role]
    || (conversation?.kind === STAFF ? 'Colleague' : 'Borrower');
  return {name: conversation?.interlocutor?.fullName || role, role};
}

// Conversations nobody has written in yet stay out of the inbox, except the open one (for example
// one just started from a loan file).
export function visibleConversations(conversations, selectedId) {
  return (conversations || []).filter(conversation => conversation.lastMessagePreview || conversation.id === selectedId);
}

export function unreadCount(conversations) {
  return (conversations || []).filter(conversation => conversation.unread).length;
}
