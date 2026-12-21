"""Evaluation-only arm C. Run python3 -B scripts/variant.py to review the diff
and full source-manifest SHA-256 (same serialization as B). No export/install.
Pass derive(baseline.source()) through B's runtime visibility filter, never
serve this whole tree. Identify C by experiment and digest, not its banner.

Allowed edits (inclusive lines in the verified original): replace the core
solver default, its stage 4 and recipient directives, and the formal guide's
route priority and implicit tool requirements. The other six stage guides
link to proof obligations or applicable routes, not mandated tools. The host
prompt and icon select none. The explicitly opt-in policy is unchanged.
"""
import argparse
import difflib
import json

if __package__:
    from . import baseline
else:
    import baseline

EXPERIMENT = 'proof-selection-v1'
SOURCE_SHA256 = '1bdedd3171f2ddb8d3507aca44511f52ff34765718986a15366d214fe4e0b8b9'

_EDITS = {
    'SKILL.md': [
        (112, 114, """For a material rule, identify the domain, assumptions, observable effect and
a possible violation. **Attempt the least costly method that settles it**:
a direct argument for a simple bound, exhaustive checks against independent
expectations for small domains, explicit histories, controlled schedules or
[formal analysis](references/formal-verification.md) for interacting steps.
Prefer trusted local gdp-wired when required, when existing project proofs
depend on it or when it materially strengthens the check. Don't probe for
it by default. Attempt the chosen proof during design
"""),
        (117, 117, """For a handoff, pass the relevant law, method, controls and fallback;
"""),
    ],
    'references/verification.md': [
        (44, 44, """For expressible rules, [try a decisive proof](formal-verification.md) within
"""),
    ],
    'references/handoff.md': [
        (75, 75, """use the least costly permitted proof that settles the claim, preserving
required methods. Recommend trusted local gdp-wired when existing proofs
depend on it or it materially strengthens the check. Include a valid control
and have the recipient check the real
"""),
    ],
    'references/formal-verification.md': [
        (32, 32, """Choose the least costly method that settles the claim. Honor required methods.
Try a direct argument for a simple invariant (base and preservation), complete
enumeration against independent expectations for a small domain, or explicit
histories, counterexamples, controlled schedules or formal analysis for
interleavings, migration, progress or isolation. Use existing evidence and verified
"""),
        (37, 37, """
Prefer trusted local gdp-wired when required, when existing project proofs
depend on it or when it materially strengthens the check. Only if selected,
use the applicable routes, capability checks and tool calls in this guide.

"""),
    ],
}


def derive(files: dict[str, bytes]) -> dict[str, bytes]:
    result = baseline.verify(files).copy()
    for name, edits in _EDITS.items():
        lines = files[name].splitlines(keepends=True)
        for first, last, replacement in reversed(edits):
            lines[first - 1:last] = [replacement.encode()]
        result[name] = b''.join(lines)

    hashes = {name: baseline.sha(data) for name, data in result.items()}
    digest = baseline.sha(json.dumps(hashes, sort_keys=True, separators=(',', ':')).encode())
    if digest != SOURCE_SHA256:
        raise ValueError(f'unreviewed {EXPERIMENT} source digest: {digest}')
    return result


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__, allow_abbrev=False)
    baseline.add_origins(parser)
    args = parser.parse_args()
    try:
        original = baseline.source(args.archive, args.git)
        variant = derive(original)
    except (ValueError, OSError) as exc:
        parser.error(str(exc))
    print(EXPERIMENT, 'source_tree', len(variant), SOURCE_SHA256)
    for path in sorted(variant):
        if original[path] != variant[path]:
            print(''.join(difflib.unified_diff(
                original[path].decode().splitlines(keepends=True),
                variant[path].decode().splitlines(keepends=True),
                f'B/{path}', f'C/{path}',
            )), end='')
