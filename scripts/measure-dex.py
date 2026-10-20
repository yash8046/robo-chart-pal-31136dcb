"""Read-only AAB DEX measurements; Python standard library, no bytecode rewriting."""
import hashlib
import json
import struct
import sys
import zipfile
import zlib
from pathlib import Path


def measure_dex(data):
    def u32(offset):
        return struct.unpack_from('<I', data, offset)[0]

    def uleb(offset):
        value = shift = 0
        while True:
            byte = data[offset]
            offset += 1
            value |= (byte & 127) << shift
            if byte < 128:
                return value, offset
            shift += 7

    strings = []
    for i in range(u32(56)):
        offset = u32(u32(60) + i * 4)
        _, offset = uleb(offset)
        end = data.index(0, offset)
        strings.append(data[offset:end].decode('utf-8', errors='replace'))
    types = [strings[u32(u32(68) + i * 4)] for i in range(u32(64))]
    protos = []
    for i in range(u32(72)):
        offset = u32(76) + i * 12
        params = u32(offset + 8)
        args = [] if not params else [types[struct.unpack_from('<H', data, params + 4 + j * 2)[0]] for j in range(u32(params))]
        protos.append('(' + ''.join(args) + ')' + types[u32(offset + 4)])
    methods = []
    for i in range(u32(88)):
        cls, proto, name = struct.unpack_from('<HHI', data, u32(92) + i * 8)
        methods.append(types[cls] + '->' + strings[name] + protos[proto])
    fields = []
    for i in range(u32(80)):
        cls, typ, name = struct.unpack_from('<HHI', data, u32(84) + i * 8)
        fields.append(types[cls] + '->' + strings[name] + ':' + types[typ])
    definitions = {}
    defined_methods = defined_fields = code_units = 0
    synthetic_methods = bridge_methods = 0
    for i in range(u32(96)):
        offset = u32(100) + i * 32
        cls, flags, super_idx, _, _, annotations, class_data, _ = struct.unpack_from('<8I', data, offset)
        item = {'super': None if super_idx == 0xffffffff else types[super_idx], 'flags': flags, 'fields': [], 'methods': {}, 'annotations_present': bool(annotations)}
        if class_data:
            counts = []
            for _ in range(4):
                n, class_data = uleb(class_data)
                counts.append(n)
            for count in counts[:2]:
                index = 0
                for _ in range(count):
                    delta, class_data = uleb(class_data)
                    access, class_data = uleb(class_data)
                    index += delta
                    item['fields'].append([fields[index], access])
                    defined_fields += 1
            for count in counts[2:]:
                index = 0
                for _ in range(count):
                    delta, class_data = uleb(class_data)
                    access, class_data = uleb(class_data)
                    code, class_data = uleb(class_data)
                    index += delta
                    units = u32(code + 12) if code else 0
                    item['methods'][methods[index]] = {'flags': access, 'code_units': units}
                    defined_methods += 1
                    synthetic_methods += bool(access & 0x1000)
                    bridge_methods += bool(access & 0x40)
                    code_units += units
        definitions[types[cls]] = item
    integrity = {
        'magic_valid': data[:4] == b'dex\n' and data[7] == 0,
        'file_size_valid': u32(32) == len(data),
        'header_size_valid': u32(36) == 112,
        'endian_valid': u32(40) == 0x12345678,
        'sha1_valid': hashlib.sha1(data[32:]).digest() == data[12:32],
        'adler32_valid': (zlib.adler32(data[12:]) & 0xffffffff) == u32(8),
    }
    if not all(integrity.values()):
        raise ValueError(f'Invalid DEX header/checksum: {integrity}')
    return {
        'uncompressed_bytes': len(data), 'defined_classes': len(definitions),
        'method_ids': len(methods), 'field_ids': len(fields),
        'defined_methods': defined_methods, 'defined_fields': defined_fields,
        'synthetic_methods': synthetic_methods, 'bridge_methods': bridge_methods,
        'instruction_code_units': code_units, 'integrity': integrity,
        'sha256': hashlib.sha256(data).hexdigest(), 'classes': definitions,
    }


def measure_aab(file):
    result = {'aab_bytes': Path(file).stat().st_size, 'aab_sha256': hashlib.sha256(Path(file).read_bytes()).hexdigest(), 'dex': []}
    with zipfile.ZipFile(file) as archive:
        for entry in archive.infolist():
            if entry.filename.endswith('.dex'):
                metrics = measure_dex(archive.read(entry))
                result['dex'].append({'name': entry.filename, 'compressed_bytes': entry.compress_size, **metrics})
    keys = ['uncompressed_bytes', 'compressed_bytes', 'defined_classes', 'method_ids', 'field_ids', 'defined_methods', 'defined_fields', 'instruction_code_units', 'synthetic_methods', 'bridge_methods']
    result['totals'] = {key: sum(d[key] for d in result['dex']) for key in keys}
    result['totals']['dex_count'] = len(result['dex'])
    return result


if __name__ == '__main__':
    if len(sys.argv) != 3:
        raise SystemExit('Usage: python3 scripts/measure-dex.py input.aab output.json')
    result = measure_aab(sys.argv[1])
    Path(sys.argv[2]).write_text(json.dumps(result, indent=2))
    print(json.dumps(result['totals'], indent=2))