/** What the Listen button says for the "আজকের কাজ" list. Pure, for the node tests. */
export interface SpokenTask {
  when: string;
  title: string;
  detail: string;
  /** Today's weather warning for this task, or ''. */
  warning: string;
}

export function taskListSpeech(tasks: SpokenTask[], lang: 'bn' | 'en'): string {
  const stop = lang === 'bn' ? '।' : '.';
  const end = (text: string) => (/[।.!?]$/.test(text) ? text : `${text}${stop}`);
  // The warning comes before the detail: it can overrule the task.
  return tasks
    .map((t) => [`${t.when}: ${t.title}`, t.warning, t.detail].map((part) => part.trim()).filter(Boolean).map(end).join(' '))
    .join(' ');
}
