"""Generate minimal valid PDF placeholder files for the three resource downloads."""
import os

def pdf_escape(s):
    """Escape parentheses and backslashes for PDF string literals."""
    return s.replace('\\', '\\\\').replace('(', r'\(').replace(')', r'\)')

def build_pdf(title, subtitle):
    stream_text = (
        'BT '
        '/F1 18 Tf '
        '72 730 Td '
        f'({pdf_escape(title)}) Tj '
        '0 -28 Td '
        '/F1 11 Tf '
        f'({pdf_escape(subtitle)}) Tj '
        '0 -22 Td '
        '(Your full document will be sent to your email.) Tj '
        '0 -22 Td '
        '(Replace this file with the real PDF when ready.) Tj '
        'ET'
    )
    stream_bytes = stream_text.encode('latin-1')

    # Build each PDF object as bytes
    def make_obj(n, body_str):
        return f'\n{n} 0 obj\n{body_str}\nendobj'.encode('latin-1')

    o1 = make_obj(1, '<< /Type /Catalog /Pages 2 0 R >>')
    o2 = make_obj(2, '<< /Type /Pages /Kids [3 0 R] /Count 1 >>')
    o3 = make_obj(3, (
        '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] '
        '/Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>'
    ))
    o4 = (
        f'\n4 0 obj\n<< /Length {len(stream_bytes)} >>\nstream\n'.encode('latin-1')
        + stream_bytes
        + b'\nendstream\nendobj'
    )
    o5 = make_obj(5, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>')

    header = b'%PDF-1.4'
    objects = [o1, o2, o3, o4, o5]

    body = header
    offsets = []
    for obj_bytes in objects:
        offsets.append(len(body))
        body += obj_bytes

    xref_pos = len(body)
    xref_lines = ['xref', '0 6', '0000000000 65535 f ']
    for off in offsets:
        xref_lines.append(f'{off:010d} 00000 n ')
    xref_lines += [
        'trailer',
        '<< /Size 6 /Root 1 0 R >>',
        'startxref',
        str(xref_pos),
        '%%EOF',
        '',
    ]
    xref_bytes = ('\n' + '\n'.join(xref_lines)).encode('latin-1')

    return body + xref_bytes


PDFs = [
    (
        'ai-operator-framework.pdf',
        'AI Operator Framework',
        'Workflows | Agents | Tools  -  Your AI operating system.',
    ),
    (
        'ai-prompt-starter-kit.pdf',
        'AI Prompt Starter Kit',
        'Ready-to-use prompts for leads, CRM, follow-up, and content.',
    ),
    (
        'small-business-automation-guide.pdf',
        'Small Business Automation Guide',
        'Step-by-step: build your first AI loop from lead to payment.',
    ),
]

out_dir = os.path.join(os.path.dirname(__file__), 'public', 'pdfs')
for filename, title, subtitle in PDFs:
    path = os.path.join(out_dir, filename)
    data = build_pdf(title, subtitle)
    with open(path, 'wb') as f:
        f.write(data)
    print(f'  created  {path}  ({len(data)} bytes)')

print('Done.')
