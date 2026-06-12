declare module "cloudflare:test" {
	interface ProvidedEnv extends Env {}
}
 declare global {

	interface process {
		env
	}
 }