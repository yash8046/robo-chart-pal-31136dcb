"""Conservative app-private identifier census; never counts library names or inline frames.

Usage: python3 scripts/audit-r8-identifiers.py javac-classes mapping.txt metrics.json output.json
Denominator: eligible source identifiers with an unambiguous residual definition in DEX.
Removed/inlined identifiers are reported separately, not credited as renamed.
"""
import json
import re
import struct
import sys
from pathlib import Path


def class_members(file):
    data = Path(file).read_bytes()
    pos = 8

    def read(fmt):
        nonlocal pos
        value = struct.unpack_from('>' + fmt, data, pos)
        pos += struct.calcsize('>' + fmt)
        return value[0] if len(value) == 1 else value

    count = read('H')
    cp = [None] * count
    index = 1
    while index < count:
        tag = read('B')
        if tag == 1:
            size = read('H')
            cp[index] = data[pos:pos + size].decode('utf8', errors='replace')
            pos += size
        elif tag in (7, 8, 16, 19, 20):
            cp[index] = read('H')
        elif tag in (3, 4, 9, 10, 11, 12, 17, 18):
            pos += 4
        elif tag in (5, 6):
            pos += 8
            index += 1
        elif tag == 15:
            pos += 3
        else:
            raise ValueError(tag)
        index += 1
    flags, owner, _ = read('HHH')
    owner = cp[cp[owner]].replace('/', '.')
    interfaces = read('H')
    pos += 2 * interfaces
    result = {'owner': owner, 'flags': flags, 'fields': [], 'methods': []}
    for kind in ('fields', 'methods'):
        for _ in range(read('H')):
            access, name, descriptor = read('HHH')
            attributes = []
            for _ in range(read('H')):
                attr, size = read('HI')
                attributes.append(cp[attr])
                pos += size
            result[kind].append({'name': cp[name], 'descriptor': cp[descriptor], 'flags': access,
                                 'attributes': attributes})
    return result


def mapping_definitions(file):
    classes, members = {}, {}
    owner = None
    groups = {}
    for line in Path(file).read_text().splitlines():
        if not line or line.lstrip().startswith('#'):
            continue
        if not line.startswith(' '):
            match = re.fullmatch(r'(\S+) -> (\S+):', line)
            if match:
                owner, target = match.groups()
                classes[owner] = target
            continue
        if not owner or ' -> ' not in line:
            continue
        left, target = line.strip().rsplit(' -> ', 1)
        if '(' not in left:
            typ, name = left.split(' ', 1)
            members.setdefault((owner, 'fields', name), set()).add(target)
            continue
        match = re.match(r'(?:(\d+:\d+):)?\S+ ([^ (]+)\(', left)
        if match:
            interval, name = match.groups()
            # R8 lists the outermost frame last for the same residual line interval.
            groups[(owner, target, interval or left)] = name
    for (owner, target, _), name in groups.items():
        if '.' not in name:
            members.setdefault((owner, 'methods', name), set()).add(target)
    return classes, members


def audit(inputs, mapping, metrics):
    classes, members = mapping_definitions(mapping)
    dex = {k: v for part in metrics['dex'] for k, v in part['classes'].items()}
    internal = {'AdsInitializer', 'AppOpenAdManager', 'BannerAdManager', 'NativeAdManager', 'StartupTrace'}
    result = {'classes': [], 'methods': [], 'fields': [], 'excluded_or_absent': []}
    for file in sorted(Path(inputs).rglob('*.class')):
        source = class_members(file)
        owner = source['owner']
        if not owner.startswith('com.algo.insight.') or '$' in owner:
            continue
        target = classes.get(owner, owner)
        definition = dex.get('L' + target.replace('.', '/') + ';')
        if owner.rsplit('.', 1)[-1] in internal and definition:
            result['classes'].append({'original': owner, 'residual': target, 'renamed': owner != target})
        for kind in ('methods', 'fields'):
            for item in source[kind]:
                name = item['name']
                # Only private, non-synthetic implementations; annotated methods and
                # constructors are conservatively excluded regardless of annotation type.
                if not item['flags'] & 2 or item['flags'] & 0x1000 or name.startswith('<'):
                    continue
                if kind == 'methods' and any('Annotation' in attr for attr in item['attributes']):
                    continue
                targets = members.get((owner, kind, name), set())
                residual_names = set()
                if definition:
                    signatures = definition['methods'] if kind == 'methods' else [x[0] for x in definition['fields']]
                    residual_names = {sig.split('->')[1].split('(')[0].split(':')[0] for sig in signatures}
                targets &= residual_names
                row = {'original': owner + '->' + name + item['descriptor']}
                # Exclude overloaded source names; exact mapping attribution would need
                # residual-signature/merge handling. Do not fabricate that association.
                overloads = sum(x['name'] == name for x in source[kind])
                if len(targets) != 1 or overloads != 1:
                    result['excluded_or_absent'].append({**row, 'reason': 'absent/inlined or ambiguous residual attribution'})
                    continue
                renamed = next(iter(targets))
                result[kind].append({**row, 'residual_owner': target, 'residual_name': renamed, 'renamed': name != renamed})
    result['percentages'] = {}
    for kind in ('classes', 'methods', 'fields'):
        eligible = len(result[kind])
        renamed = sum(item['renamed'] for item in result[kind])
        result['percentages'][kind] = {'eligible_surviving': eligible, 'renamed': renamed,
                                     'percentage': 100 * renamed / eligible if eligible else None}
    return result


if __name__ == '__main__':
    if len(sys.argv) != 5:
        raise SystemExit(__doc__)
    result = audit(sys.argv[1], sys.argv[2], json.loads(Path(sys.argv[3]).read_text()))
    Path(sys.argv[4]).write_text(json.dumps(result, indent=2))
    print(json.dumps(result['percentages'], indent=2))