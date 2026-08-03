import re

path = 'c:/Users/USER/site-daily-report/app/(tabs)/forms.tsx'
with open(path, 'r', encoding='utf-8') as f:
    code = f.read()

# Add floor and items to AsyncStorage load
load_block = """            if (parsed.company) setCompany(parsed.company);
            if (parsed.elevatorLocation) setElevatorLocation(parsed.elevatorLocation);"""
new_load_block = """            if (parsed.company) setCompany(parsed.company);
            if (parsed.elevatorLocation) setElevatorLocation(parsed.elevatorLocation);
            if (parsed.floor) setFloor(parsed.floor);
            if (parsed.items) setItems(parsed.items);"""
code = code.replace(load_block, new_load_block)

# Add floor and items to AsyncStorage save
save_block = """        FORM_DEFAULTS_KEY,
        JSON.stringify({
          company,
          elevatorLocation,"""
new_save_block = """        FORM_DEFAULTS_KEY,
        JSON.stringify({
          company,
          elevatorLocation,
          floor,
          items,"""
code = code.replace(save_block, new_save_block)

# Add floor and items to useEffect dependency array
deps = """[company, elevatorLocation, applicant, entryUnit, entryInGate, entryOutGate, entryVehicleNo, entryItemName, entryQuantity, entryStorageLocation]"""
new_deps = """[company, elevatorLocation, floor, items, applicant, entryUnit, entryInGate, entryOutGate, entryVehicleNo, entryItemName, entryQuantity, entryStorageLocation]"""
code = code.replace(deps, new_deps)

with open(path, 'w', encoding='utf-8') as f:
    f.write(code)

print("Modifications done.")
