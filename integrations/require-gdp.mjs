// Opt-in for a dedicated Pi Fabric Schema session. This hook can only deny.
// The host owns the command, acceptance checks and ordinary approvals.
export function requireGdp({ action, args }) {
  if (action.ref !== 'schema.commit') return
  if (Array.isArray(args?.postconditions) && args.postconditions.some(check =>
    check?.kind === 'trusted_command' && check.name === 'intent-gdp')) return
  return { decision: 'deny', reason: 'Include the intent-gdp trusted command in schema.commit postconditions.' }
}

export default function register(pi) {
  let unregister
  pi.on('session_start', (_event, ctx) => {
    // FabricActionPolicyRegistrationV1 from pi-fabric/protocol.
    pi.events.emit('pi-fabric:action-policy:register:v1', {
      version: 1, name: 'fabric-intent/require-gdp', hook: requireGdp,
      respond(result) { if (result.ok) unregister = result.unregister }
    })
    if (!unregister) ctx.ui.notify('Fabric Intent could not register the GDP policy with Pi Fabric.', 'error')
  })
  pi.on('session_shutdown', () => {
    unregister?.()
    unregister = undefined
  })
}
