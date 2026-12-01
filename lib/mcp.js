const definitions = {
  list: ['List lesson titles, status, and links. Set trash to list lessons in Trash. Excludes messages and source contents.',
    { trash: 'boolean' }, []],
  create: ['Create one lesson conversation.', { minutes: 'integer', autoPublish: 'boolean', model: 'string' }, []],
  inspect: ['Read the brief, conversation, status, and revisions. Optionally include private source text.', { includeSources: 'boolean' }],
  source: ['Attach a private text source.', { name: 'string', text: 'string' }, ['name', 'text']],
  syncRepository: ['Save the private sources and latest lesson revision in GitHub.', {}],
  message: ['Send a creator request to create or revise a lesson using an optional available build model.',
    { text: 'string', autoPublish: 'boolean', model: 'string' }, ['text']],
  followup: ['Ask a teaching question in the existing T3 thread and return its reply to the Studio conversation.',
    { text: 'string' }, ['text']],
  retry: ['Retry the failed lesson step with the existing brief and sources.', {}],
  build: ['Build the current agreed lesson plan.', {}],
  preview: ['Get the creator-only URL for a revision preview.', { revision: 'string' }],
  publish: ['Check and publish a revision at the lesson’s unlisted URL.', { revision: 'string' }],
  unpublish: ['Remove the lesson from public access.', {}],
  restore: ['Restore a previously published revision at the same URL.', { revision: 'string' }, ['revision']],
  renderMedia: ['Prepare media for one specific revision. Check progress with lesson_inspect.', { revision: 'string', kind: 'string' }, ['revision', 'kind']],
};

export function mcpHandler(call) {
  const entries = Object.entries(definitions).map(([op, [description, props, required = []]]) => {
    const name = 'lesson_' + op.replace(/[A-Z]/g, letter => '_' + letter.toLowerCase());
    const needsId = op !== 'create' && op !== 'list';
    const properties = Object.fromEntries(Object.entries(needsId ? { id: 'string', ...props } : props)
      .map(([key, type]) => [key, { type }]));
    if (properties.kind) properties.kind.enum = ['video', 'audio'];
    return { name, op, tool: { name, description, inputSchema: { type: 'object', properties,
      required: needsId ? ['id', ...required] : required, additionalProperties: false } } };
  });
  const error = (id, code, message) => ({ jsonrpc: '2.0', id: id ?? null, error: { code, message } });
  return async request => {
    if (request?.jsonrpc !== '2.0' || typeof request.method !== 'string') {
      return error(request?.id, -32600, 'Invalid Request');
    }
    if (!Object.hasOwn(request, 'id')) return null;
    const { id, method, params } = request;
    const ok = result => ({ jsonrpc: '2.0', id, result });
    if (method === 'initialize') return ok({
      protocolVersion: ['2025-03-26', '2025-06-18', '2025-11-25'].includes(params?.protocolVersion)
        ? params.protocolVersion : '2025-11-25',
      capabilities: { tools: {} }, serverInfo: { name: 'lesson-studio', version: '0.1.0' },
    });
    if (method === 'ping') return ok({});
    if (method === 'tools/list') return ok({ tools: entries.map(entry => entry.tool) });
    if (method !== 'tools/call') return error(id, -32601, 'Method not found');
    const entry = entries.find(item => item.name === params?.name);
    if (!entry) return error(id, -32602, 'Unknown lesson tool');
    try {
      const result = await call(entry.op, params.arguments ?? {});
      return ok({ content: [{ type: 'text', text: JSON.stringify(result) }], structuredContent: result });
    } catch (err) {
      return ok({ isError: true, content: [{ type: 'text', text: err.status ? err.message : 'Lesson operation failed.' }] });
    }
  };
}
