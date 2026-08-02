const fs = require('fs');
const path = 'c:/Users/USER/site-daily-report/components/FastInputPanel.tsx';
let code = fs.readFileSync(path, 'utf8');

// Add onToggleCategory to props
code = code.replace(
  /onSelectProject: \(name: string\) => void;/,
  "onSelectProject: (name: string) => void;\n  onToggleCategory: (catId: string) => void;"
);

code = code.replace(
  /onSelectProject,\n  defaultFloor/,
  "onSelectProject,\n  onToggleCategory,\n  defaultFloor"
);

// Replace toggleCategoryBody implementation
code = code.replace(
  /const toggleCategoryBody = useCallback\([\s\S]*?\n    \},\n    \[\]\n  \);/g,
  const toggleCategoryBody = useCallback((catId: string) => {
    onToggleCategory(catId);
  }, [onToggleCategory]);
);

// Remove the hydration useEffect
code = code.replace(/  \/\/ Load preferences\n  useEffect\(\(\) => \{[\s\S]*?    \};\n  \}, \[\]\);\n/g, "");

// Remove useFocusEffect
code = code.replace(/  useFocusEffect\([\s\S]*?  \);\n/g, "");

// Remove preferences save useEffect
code = code.replace(/  \/\/ \?好\?\?寫入[\s\S]*?    \}, \[currentBuilding, floorNumber\]\);\n/g, "");

// Remove handleSaveSettings completely
code = code.replace(/  const handleSaveSettings = async \(\{[\s\S]*?  \};\n/g, "");

// Just to be safe, there might be other stray useEffects. Let's find prefsTimerRef
code = code.replace(/  const prefsTimerRef = useRef[\s\S]*?\}, \[projectName\]\);\n/g, "");
// wait, the one with [currentBuilding, floorNumber, rememberLastFloor]
code = code.replace(/  const prefsTimerRef = useRef[\s\S]*?\}, \[projectName, currentBuilding, floorNumber, rememberLastFloor\]\);\n/g, "");

fs.writeFileSync(path, code);
console.log('done');
