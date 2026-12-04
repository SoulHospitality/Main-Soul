import { unitPhotos } from './photo-slider';

describe('unit photos for the list slider', () => {
  it('puts the cover first, drops repeats and empties, and caps the count', () => {
    expect(unitPhotos({ cover_url: 'b', photo_urls: ['a', 'b', '', 'c'] })).toEqual(['b', 'a', 'c']);
    expect(unitPhotos({ cover_url: null, photo_urls: null })).toEqual([]);
    expect(unitPhotos({ photo_urls: Array.from({ length: 12 }, (_, i) => `p${i}`) })).toHaveLength(8);
  });
});
