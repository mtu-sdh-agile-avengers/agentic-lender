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

// --- paging ------------------------------------------------------------------------------------

export const MESSAGE_PAGE_SIZE = 100; // AL-Core's maximum

const notIn = (messages, page) => {
  const ids = new Set(messages.map(message => message.id));
  return page.filter(message => !ids.has(message.id));
};

// Both work on {messages, more}: what is loaded, oldest first, and whether older ones may exist.

// The latest page, asked for again every few seconds. Older messages stay loaded, unless a whole page is
// new: then messages in between would be missing, so the list starts again from this page.
export function addLatest({messages, more}, page) {
  const added = notIn(messages, page);
  return added.length === MESSAGE_PAGE_SIZE ? {messages: page, more: true} : {messages: [...messages, ...added], more};
}

// The page before the oldest loaded message. AL-Core returns that message again, so it is left out.
export function addOlder({messages}, page) {
  const added = notIn(messages, page);
  return {messages: [...added, ...messages], more: added.length > 0 && page.length === MESSAGE_PAGE_SIZE};
}

export function unreadCount(conversations) {
  return (conversations || []).filter(conversation => conversation.unread).length;
}
