const fs = require('fs');
const content = fs.readFileSync('c:/Users/USER/site-daily-report/app/(tabs)/forms.tsx', 'utf8');
if (content.includes('臺北市西區門戶計畫')) {
    console.log('YES IT HAS IT');
} else {
    console.log('NO IT DOES NOT');
}
