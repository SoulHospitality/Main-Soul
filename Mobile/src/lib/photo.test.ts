import { photo } from './photo';

describe('photo sizes', () => {
  it('asks Google for the shown width in WebP, replacing any size already set', () => {
    expect(photo('https://lh3.googleusercontent.com/abc', 720)).toBe('https://lh3.googleusercontent.com/abc=w720-rw');
    expect(photo('https://lh3.googleusercontent.com/abc=w1600-h1200', 1080)).toBe('https://lh3.googleusercontent.com/abc=w1080-rw');
  });
  it('uses the website Cloudinary rule, and leaves other URLs alone', () => {
    expect(photo('https://res.cloudinary.com/x/image/upload/v1/a.jpg', 900)).toBe('https://res.cloudinary.com/x/image/upload/c_limit,w_900/f_auto,q_auto:good/v1/a.jpg');
    expect(photo('https://soulhospitality.co/soul-brand/coast-3.jpg', 900)).toBe('https://soulhospitality.co/soul-brand/coast-3.jpg');
    expect(photo(null, 900)).toBe('');
  });
});
