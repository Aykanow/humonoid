import psutil


def measure():
    ram = psutil.virtual_memory()
    disk = psutil.disk_usage(".")
    return dict(cpu=dict(percent=psutil.cpu_percent()),
                memory=dict(percent=ram.percent, available_gb=round(ram.available / 2**30, 1)),
                disk=dict(percent=disk.percent))
