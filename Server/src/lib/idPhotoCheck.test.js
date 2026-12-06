const test = require('node:test');
const assert = require('node:assert/strict');
const { checkIdPhoto, readVerdict, fileBlock } = require('./idPhotoCheck');

const jpeg = { buffer: Buffer.from('fake-jpeg'), mimetype: 'image/jpeg' };
const answer = (obj, extra = {}) => ({ stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify(obj) }], ...extra });
const fakeApi = (respond) => ({ messages: { create: async (req) => respond(req) } });

test('fileBlock: images and PDFs only, and not too large', () => {
  assert.equal(fileBlock(jpeg).type, 'image');
  assert.equal(fileBlock({ buffer: Buffer.from('x'), mimetype: 'image/jpg' }).source.media_type, 'image/jpeg');
  assert.equal(fileBlock({ buffer: Buffer.from('x'), mimetype: 'application/pdf' }).type, 'document');
  assert.equal(fileBlock({ buffer: Buffer.from('x'), mimetype: 'image/heic' }), null);
  assert.equal(fileBlock({ buffer: Buffer.alloc(4 * 1024 * 1024), mimetype: 'image/png' }), null);
  assert.equal(fileBlock({}), null);
});

test('readVerdict reads the JSON answer and ignores anything else', () => {
  assert.deepEqual(readVerdict(answer({ is_id: true, kind: 'passport' })), { isId: true, kind: 'passport' });
  assert.deepEqual(readVerdict(answer({ is_id: false, kind: 'not_id' })), { isId: false, kind: 'not_id' });
  assert.deepEqual(readVerdict(answer({ is_id: true, kind: 'not_id' })), { isId: false, kind: 'not_id' });
  assert.equal(readVerdict(answer({ is_id: 'yes', kind: 'passport' })), null);
  assert.equal(readVerdict({ stop_reason: 'refusal', content: [] }), null);
  assert.equal(readVerdict({ content: [{ type: 'text', text: 'not json' }] }), null);
});

test('checkIdPhoto asks Haiku 5.5 with structured output and low effort', async () => {
  let sent;
  const r = await checkIdPhoto(jpeg, { api: fakeApi((req) => ((sent = req), answer({ is_id: true, kind: 'national_id' }))) });
  assert.deepEqual(r, { checked: true, isId: true, kind: 'national_id' });
  assert.equal(sent.model, 'claude-haiku-5-5');
  assert.equal(sent.output_config.effort, 'low');
  assert.equal(sent.output_config.format.type, 'json_schema');
  assert.equal(sent.messages[0].content[0].type, 'image');
});

test('fails open: no key, API error, refusal, unsupported file', async () => {
  assert.deepEqual(await checkIdPhoto(jpeg, { api: null }), { checked: false, isId: null });
  assert.deepEqual(
    await checkIdPhoto(jpeg, { api: fakeApi(() => { throw Object.assign(new Error('overloaded'), { status: 529 }); }) }),
    { checked: false, isId: null }
  );
  assert.deepEqual(await checkIdPhoto(jpeg, { api: fakeApi(() => ({ stop_reason: 'refusal', content: [] })) }), {
    checked: false,
    isId: null,
  });
  assert.deepEqual(await checkIdPhoto({ buffer: Buffer.from('x'), mimetype: 'image/heic' }, { api: fakeApi(() => answer({ is_id: false, kind: 'not_id' })) }), {
    checked: false,
    isId: null,
  });
});
