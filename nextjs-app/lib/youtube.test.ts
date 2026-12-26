import { describe, expect, it } from 'vitest';
import { idDoYoutube } from './youtube';
describe('idDoYoutube', () => {
  it.each(['jfKfPfyJRkM', 'https://www.youtube.com/embed/jfKfPfyJRkM', 'https://youtu.be/jfKfPfyJRkM?t=10', 'https://www.youtube.com/watch?app=desktop&v=jfKfPfyJRkM', 'youtube.com/live/jfKfPfyJRkM', ' https://m.youtube.com/shorts/jfKfPfyJRkM '])('aceita %s', (v) => expect(idDoYoutube(v)).toBe('jfKfPfyJRkM'));
  it.each([null, '', 'abc', 'https://evil.com/watch?v=jfKfPfyJRkM', 'https://youtube.com.evil.com/embed/jfKfPfyJRkM', 'https://youtu.be/curto'])('recusa %s', (v) => expect(idDoYoutube(v)).toBeNull());
});
