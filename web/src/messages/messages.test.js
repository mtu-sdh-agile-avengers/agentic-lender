import test from 'node:test';
import assert from 'node:assert/strict';
import {canMessageColleague, colleagueLabel, otherPerson, visibleConversations, unreadCount} from './messages.js';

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

test('unread conversations are counted', () => {
  assert.equal(unreadCount([{unread: true}, {unread: false}, {unread: true}]), 2);
  assert.equal(unreadCount(null), 0);
});
