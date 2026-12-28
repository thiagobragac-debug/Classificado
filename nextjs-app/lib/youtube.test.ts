import { describe, expect, it } from 'vitest';
import { idDoYoutube, idsDoYoutube, playerDoYoutube } from './youtube';
describe('idDoYoutube', () => {
  it.each(['jfKfPfyJRkM', 'https://www.youtube.com/embed/jfKfPfyJRkM', 'https://youtu.be/jfKfPfyJRkM?t=10', 'https://www.youtube.com/watch?app=desktop&v=jfKfPfyJRkM', 'youtube.com/live/jfKfPfyJRkM', ' https://m.youtube.com/shorts/jfKfPfyJRkM '])('aceita %s', (v) => expect(idDoYoutube(v)).toBe('jfKfPfyJRkM'));
  it.each([null, '', 'abc', 'https://evil.com/watch?v=jfKfPfyJRkM', 'https://youtube.com.evil.com/embed/jfKfPfyJRkM', 'https://youtu.be/curto'])('recusa %s', (v) => expect(idDoYoutube(v)).toBeNull());
});

describe('vários vídeos', () => {
  it('aceita vírgula, espaço e linha, sem repetir', () =>
    expect(idsDoYoutube('jfKfPfyJRkM, https://youtu.be/zwhIiTb6MhA\n6qqkXQ5DuO8 jfKfPfyJRkM')).toEqual(['jfKfPfyJRkM', 'zwhIiTb6MhA', '6qqkXQ5DuO8']));
  it.each([null, '', ' , ', 'jfKfPfyJRkM,errado', Array(21).fill('jfKfPfyJRkM').join(',')])('recusa %s', (v) => expect(idsDoYoutube(v)).toEqual([]));
  it('um vídeo não repete; vários tocam em sequência e recomeçam', () => {
    expect(playerDoYoutube(['jfKfPfyJRkM'])).toBe('https://www.youtube.com/embed/jfKfPfyJRkM?autoplay=1&mute=1');
    expect(playerDoYoutube(['jfKfPfyJRkM', 'zwhIiTb6MhA', '6qqkXQ5DuO8'])).toBe('https://www.youtube.com/embed/jfKfPfyJRkM?autoplay=1&mute=1&loop=1&playlist=jfKfPfyJRkM,zwhIiTb6MhA,6qqkXQ5DuO8');
  });
});
