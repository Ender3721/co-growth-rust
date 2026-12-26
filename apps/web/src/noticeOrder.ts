// Shared by notification producers so batching, completion and page changes do
// not reorder notices that were created at different times.
let sequence = 0;
export const nextNoticeOrder = () => ++sequence;
