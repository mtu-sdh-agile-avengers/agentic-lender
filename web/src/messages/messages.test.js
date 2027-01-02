import test from 'node:test';
import assert from 'node:assert/strict';
import {MESSAGE_PAGE_SIZE, addLatest, addOlder, canMessageColleague, colleagueLabel, otherPerson, visibleConversations, unreadCount} from './messages.js';

const BROKER = 'broker-uid';
const OFFICER = 'officer-uid';
const assigned = {brokerId: BROKER, bankOfficerId: OFFICER};

test('the assigned broker and underwriter can message each other', () => {
  assert.equal(canMessageColleague(assigned, BROKER), true);
  assert.equal(canMessageColleague(assigned, OFFICER), true);
  assert.equal(canMessageColleague(assigned, 'someone-else'), false);
  assert.equal(canMessageColleague(assigned, null), false);
});

test('messaging opens only once both are assigned', () => {
  assert.equal(canMessageColleague({brokerId: BROKER, bankOfficerId: null}, BROKER), false);
  assert.equal(canMessageColleague({brokerId: null, bankOfficerId: null}, BROKER), false);
  assert.equal(canMessageColleague(null, BROKER), false);
});

test('each side writes to the other', () => {
  assert.equal(colleagueLabel(assigned, BROKER), 'underwriter');
  assert.equal(colleagueLabel(assigned, OFFICER), 'broker');
});

test('the other person is named with their role', () => {
  assert.deepEqual(otherPerson({kind: 'staff', interlocutor: {fullName: 'Orla Officer', role: 'underwriting_bank_officer'}}),
    {name: 'Orla Officer', role: 'Underwriter'});
  assert.deepEqual(otherPerson({kind: 'borrower', interlocutor: {fullName: 'Bríd Borrower', role: 'retail_borrower'}}),
    {name: 'Bríd Borrower', role: 'Borrower'});
  // no profile: fall back to what kind of conversation it is
  assert.deepEqual(otherPerson({kind: 'staff', interlocutor: null}), {name: 'Colleague', role: 'Colleague'});
  assert.deepEqual(otherPerson({kind: 'borrower'}), {name: 'Borrower', role: 'Borrower'});
});

test('empty conversations stay out of the inbox unless open', () => {
  const written = {id: 'a', lastMessagePreview: 'Hi'};
  const empty = {id: 'b', lastMessagePreview: null};
  assert.deepEqual(visibleConversations([written, empty], null), [written]);
  assert.deepEqual(visibleConversations([written, empty], 'b'), [written, empty]);
  assert.deepEqual(visibleConversations(undefined, null), []);
});

// messages `from` to `to`, as AL-Core returns them: oldest first
const messages = (from, to) => Array.from({length: to - from + 1}, (_, index) => ({id: `m${from + index}`}));
const ids = ({messages: loaded}) => loaded.map(message => message.id);
const range = (from, to) => messages(from, to).map(message => message.id);
const nothing = {messages: [], more: false};

test('a full first page means there may be older messages', () => {
  assert.deepEqual(addLatest(nothing, messages(1, 3)), {messages: messages(1, 3), more: false});
  assert.equal(addLatest(nothing, messages(151, 250)).more, true);
  assert.deepEqual(addLatest(nothing, []), nothing);
});

test('older messages are added above, without the one AL-Core repeats', () => {
  const latest = addLatest(nothing, messages(151, 250));
  const second = addOlder(latest, messages(52, 151)); // `before` is m151, which comes back
  assert.deepEqual(ids(second), range(52, 250));
  assert.equal(second.more, true);
  const all = addOlder(second, messages(1, 52));
  assert.deepEqual(ids(all), range(1, 250));
  assert.equal(all.more, false);
});

test('a conversation of exactly one page ends when only the repeated message comes back', () => {
  const latest = addLatest(nothing, messages(1, MESSAGE_PAGE_SIZE));
  assert.deepEqual(addOlder(latest, messages(1, 1)), {messages: messages(1, MESSAGE_PAGE_SIZE), more: false});
});

test('a refresh keeps the older messages and adds only the new ones', () => {
  const loaded = addOlder(addLatest(nothing, messages(151, 250)), messages(52, 151));
  assert.deepEqual(addLatest(loaded, messages(151, 250)), loaded);
  const refreshed = addLatest(loaded, messages(153, 252));
  assert.deepEqual(ids(refreshed), range(52, 252));
  assert.equal(refreshed.more, true);
});

test('after a long pause the list starts again from the latest page, so nothing is missing in the middle', () => {
  const refreshed = addLatest({messages: messages(1, 20), more: false}, messages(61, 160));
  assert.deepEqual(ids(refreshed), range(61, 160));
  assert.equal(refreshed.more, true);
});

test('unread conversations are counted', () => {
  assert.equal(unreadCount([{unread: true}, {unread: false}, {unread: true}]), 2);
  assert.equal(unreadCount(null), 0);
});
