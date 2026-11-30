/** "1 item", "3 items": the count with the noun in singular or plural. */
export function countLabel(count: number, noun: string): string {
  return `${count} ${count === 1 ? noun : `${noun}s`}`;
}
