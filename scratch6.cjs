const fs = require('fs');
const path = 'c:/Users/USER/site-daily-report/components/FastInputPanel.tsx';
let code = fs.readFileSync(path, 'utf8');

code = code.replace(/<\/ScrollView>\n    <\/View>/, '</ScrollView>\n      </KeyboardAvoidingView>\n    </View>');

fs.writeFileSync(path, code);
