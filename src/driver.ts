import { createRedis, type Env } from "./redis";

const tagKey = (tag: string) => `analytics:tag:${encodeURIComponent(tag)}`;

export async function addTagMember(env: Env, tag: string, member: string): Promise<boolean> {
  const added = await createRedis(env).pfadd(tagKey(tag), member);
  return added === 1;
}

export async function countTagMembers(env: Env, tag: string): Promise<number> {
  return createRedis(env).pfcount(tagKey(tag));
}
