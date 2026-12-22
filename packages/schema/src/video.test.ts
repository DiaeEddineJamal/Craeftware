import { describe, expect, it } from 'vitest';
import { videoSource } from './video.js';

describe('videoSource', () => {
  it('knows an uploaded file, or a file on another address', () => {
    expect(videoSource('/uploads/usine-1a2b3c4d.mp4')).toEqual({ kind: 'file', src: '/uploads/usine-1a2b3c4d.mp4' });
    expect(videoSource('https://cdn.example.test/a.webm')).toMatchObject({ kind: 'file' });
    expect(videoSource('')).toBeNull();
    expect(videoSource(undefined)).toBeNull();
  });

  it('knows a YouTube video from any of its addresses, without its cookies', () => {
    for (const a of [
      'https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=10',
      'https://youtu.be/dQw4w9WgXcQ?si=x',
      'https://m.youtube.com/shorts/dQw4w9WgXcQ',
      'https://www.youtube.com/embed/dQw4w9WgXcQ',
    ])
      expect(videoSource(a)).toEqual({
        kind: 'youtube',
        id: 'dQw4w9WgXcQ',
        embed: 'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ',
      });
  });

  it('knows a Vimeo video, unlisted ones too', () => {
    expect(videoSource('https://vimeo.com/76979871')).toMatchObject({ kind: 'vimeo', id: '76979871' });
    expect(videoSource('https://vimeo.com/channels/staffpicks/76979871')).toMatchObject({ id: '76979871' });
    expect(videoSource('https://vimeo.com/76979871/abcdef1234')).toMatchObject({
      embed: 'https://player.vimeo.com/video/76979871?dnt=1&h=abcdef1234',
    });
  });

  it('is not fooled by a look-alike host', () => {
    expect(videoSource('https://youtube.com.evil.test/watch?v=dQw4w9WgXcQ')).toMatchObject({ kind: 'file' });
    expect(videoSource('https://notyoutube.com/watch?v=dQw4w9WgXcQ')).toMatchObject({ kind: 'file' });
  });
});
