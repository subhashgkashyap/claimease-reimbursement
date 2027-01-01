"""Wrap a published update set's records into an importable unload file.

ServiceNow's own `export_update_set.do` processor returns an empty body when
called from page JavaScript (content-length 0, HTTP 200), so when the only way
onto the instance is the browser, the file has to be assembled by hand.

Input is whatever `sys_update_xml_list.do?XML&sysparm_query=update_set=<id>`
returns: an `<xml>` element holding one `<sys_update_xml>` per entry. Output is
the `<unload>` form that "Import Update Set from XML" accepts.

Two changes are made to each record, and they are the whole reason this script
exists:

  * `<update_set>` is blanked. It holds the sys_id of the update set on the
    source instance, which does not exist on the target.
  * `<remote_update_set>` is set to the generated header's sys_id. The loader
    normally fills this in itself, but writing it explicitly means the records
    are linked to the retrieved set whether it does or not - if they are not
    linked, Preview finds nothing and the import silently does nothing.

Usage:
    python tools/wrap_published_set.py LIST.xml OUT.xml "Set name" "Description"
"""

import io
import re
import sys
import uuid
from datetime import datetime, timezone


def wrap(list_xml, name, description, now=None, remote_sys_id=None):
    now = now or datetime.now(timezone.utc).strftime('%Y-%m-%d %H:%M:%S')
    remote_sys_id = remote_sys_id or uuid.uuid4().hex

    records = re.findall(r'<sys_update_xml>.*?</sys_update_xml>', list_xml, re.S)
    if not records:
        raise SystemExit('no <sys_update_xml> records found - is this the list XML?')

    out = [
        '<?xml version="1.0" encoding="UTF-8"?>',
        '<unload unload_date="%s">' % now,
        '<sys_remote_update_set action="INSERT_OR_UPDATE">',
        '<application display_value="Global">global</application>',
        '<application_name>Global</application_name>',
        '<application_scope>global</application_scope>',
        '<description>%s</description>' % description,
        '<is_default>false</is_default>',
        '<name>%s</name>' % name,
        '<release_date/>',
        '<remote_sys_id>%s</remote_sys_id>' % remote_sys_id,
        '<state>loaded</state>',
        '<sys_class_name>sys_remote_update_set</sys_class_name>',
        '<sys_created_on>%s</sys_created_on>' % now,
        '<sys_id>%s</sys_id>' % remote_sys_id,
        '<sys_mod_count>0</sys_mod_count>',
        '<sys_updated_on>%s</sys_updated_on>' % now,
        '<update_set/>',
        '<update_source/>',
        '</sys_remote_update_set>',
    ]

    for rec in records:
        rec = rec.replace('<sys_update_xml>',
                          '<sys_update_xml action="INSERT_OR_UPDATE">', 1)
        rec = re.sub(r'<update_set>[^<]*</update_set>|<update_set/>',
                     '<update_set/>', rec, count=1)
        rec = re.sub(r'<remote_update_set>[^<]*</remote_update_set>|<remote_update_set/>',
                     '<remote_update_set>%s</remote_update_set>' % remote_sys_id,
                     rec, count=1)
        out.append(rec)

    out.append('</unload>')
    out.append('')
    return '\n'.join(out), len(records), remote_sys_id


def main():
    if len(sys.argv) != 5:
        raise SystemExit(__doc__)
    src, dst, name, description = sys.argv[1:5]
    list_xml = io.open(src, encoding='utf-8').read()
    text, count, remote = wrap(list_xml, name, description)
    io.open(dst, 'w', encoding='utf-8', newline='\n').write(text)
    print('wrote %s' % dst)
    print('  entries       %d' % count)
    print('  remote_sys_id %s' % remote)
    print('  chars         %d' % len(text))


if __name__ == '__main__':
    main()
