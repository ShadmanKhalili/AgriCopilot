import { describe, expect, it } from 'vitest';
import { stepKinds } from './step-kinds.ts';

describe('stepKinds', () => {
  it.each([
    ['ম্যানকোজেব দিন', ['spray']],
    ['Use copper oxychloride', ['spray']],
    ['নিম তেল ছিটিয়ে দিন', ['spray']],
    ['জিংক ও বোরন দিন', ['fertilise']],
    ['জিংক ধানে দিন', ['fertilise']],
    ['জিংক ধান গাছে দিন', ['fertilise']],
    ['Add zinc and boron', ['fertilise']],
    ['চুন দিন', ['fertilise']],
    ['সারও দিন', ['fertilise']],
    ['হালকা সেচ দিন', ['irrigate']],
  ])('reads %s', (text, kinds) => {
    expect(stepKinds(text)).toEqual(kinds);
  });

  it.each([
    'জিংক ধান কাটুন',
    'জিংক সমৃদ্ধ ধান কাটুন',
    'Harvest zinc rice (BRRI dhan74)',
    'নিম গাছের ডাল পুঁতে পাখি বসার জায়গা করুন',
    'নিমন্ত্রণ দিন',
    'সারা দিন রোদে শুকান',
  ])('finds no such work in %s', (text) => {
    expect(stepKinds(text)).toEqual([]);
  });
});
