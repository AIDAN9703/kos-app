/** The news page: the newest featured post on top, and every other post below it, featured or not. */
export function splitNews<P extends { id: string; isFeatured: boolean }>(
  posts: readonly P[]
): { featuredPost: P | undefined; regularPosts: P[] } {
  const featuredPost = posts.find((post) => post.isFeatured);
  return { featuredPost, regularPosts: posts.filter((post) => post.id !== featuredPost?.id) };
}
